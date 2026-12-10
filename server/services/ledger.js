import { db } from '../db.js';
import { CREDIT_RULES } from '../config/credits.js';
import { notifyUser } from './notifications.js';

export function withTransaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function ensureWallet(userId) {
  const existing = db.prepare('SELECT * FROM credit_accounts WHERE user_id = ?').get(userId);
  if (existing) return existing;

  db.prepare(
    `INSERT OR IGNORE INTO credit_accounts (user_id, available_balance, held_balance, total_earned, total_spent)
     VALUES (?, ?, 0, ?, 0)`
  ).run(userId, CREDIT_RULES.INITIAL_ALLOCATION, CREDIT_RULES.INITIAL_ALLOCATION);

  db.prepare(
    `INSERT OR IGNORE INTO ledger_transactions
     (user_id, tx_type, direction, amount, balance_after, related_type, related_id, description, idempotency_key)
     VALUES (?, 'EARN', 'CREDIT', ?, ?, 'SYSTEM', ?, 'Initial Campus Credits allocation', ?)`
  ).run(userId, CREDIT_RULES.INITIAL_ALLOCATION, CREDIT_RULES.INITIAL_ALLOCATION, userId, `init_alloc_${userId}`);

  return db.prepare('SELECT * FROM credit_accounts WHERE user_id = ?').get(userId);
}

export function getWalletSummary(userId) {
  const account = ensureWallet(userId);
  const transactions = db
    .prepare(
      `SELECT id, tx_type, direction, amount, balance_after, related_type, related_id, description, status, created_at
       FROM ledger_transactions
       WHERE user_id = ?
       ORDER BY id DESC
       LIMIT 60`
    )
    .all(userId);
  return { account, transactions };
}

function hasIdempotencyKey(key) {
  if (!key) return false;
  return Boolean(db.prepare('SELECT 1 FROM ledger_transactions WHERE idempotency_key = ?').get(key));
}

/**
 * Places credits into escrow from borrower's available_balance -> held_balance.
 * Must be called inside or wrapped in withTransaction.
 */
export function holdEscrow({ userId, amount, relatedId, description, idempotencyKey }) {
  if (amount <= 0) return ensureWallet(userId);
  if (hasIdempotencyKey(idempotencyKey)) return ensureWallet(userId);

  const acc = ensureWallet(userId);
  if (acc.available_balance < amount) {
    throw new Error(`Insufficient Campus Credits (${acc.available_balance} available, ${amount} required).`);
  }

  const nextAvail = acc.available_balance - amount;
  const nextHeld = acc.held_balance + amount;

  db.prepare(
    "UPDATE credit_accounts SET available_balance = ?, held_balance = ?, updated_at = datetime('now') WHERE user_id = ?"
  ).run(nextAvail, nextHeld, userId);

  db.prepare(
    `INSERT INTO ledger_transactions
     (user_id, tx_type, direction, amount, balance_after, related_type, related_id, description, idempotency_key)
     VALUES (?, 'ESCROW_HOLD', 'HOLD', ?, ?, 'EXCHANGE', ?, ?, ?)`
  ).run(userId, amount, nextAvail, relatedId, description, idempotencyKey);

  notifyUser({
    userId,
    category: 'wallet',
    title: `${amount} credits placed on hold`,
    body: description,
    link: '/wallet',
    dedupeKey: idempotencyKey ? `notif_${idempotencyKey}` : null,
  });

  return db.prepare('SELECT * FROM credit_accounts WHERE user_id = ?').get(userId);
}

/**
 * Releases held escrow upon successful return: clears borrower's held_balance (records SPEND/RELEASE)
 * and credits lender's available_balance (plus optional lend bonus).
 */
export function releaseEscrowOnReturn({
  borrowerId,
  ownerId,
  amount,
  lendBonus = CREDIT_RULES.RESOURCE_LEND_REWARD,
  relatedId,
  listingTitle,
  idempotencyKey,
}) {
  if (hasIdempotencyKey(`${idempotencyKey}_borrower`)) return;

  const bAcc = ensureWallet(borrowerId);
  const actualRelease = Math.min(bAcc.held_balance, amount);
  const nextBHeld = bAcc.held_balance - actualRelease;
  const nextBSpent = bAcc.total_spent + actualRelease;

  db.prepare(
    "UPDATE credit_accounts SET held_balance = ?, total_spent = ?, updated_at = datetime('now') WHERE user_id = ?"
  ).run(nextBHeld, nextBSpent, borrowerId);

  if (actualRelease > 0) {
    db.prepare(
      `INSERT INTO ledger_transactions
       (user_id, tx_type, direction, amount, balance_after, related_type, related_id, description, idempotency_key)
       VALUES (?, 'ESCROW_RELEASE', 'RELEASE', ?, ?, 'EXCHANGE', ?, ?, ?)`
    ).run(
      borrowerId,
      actualRelease,
      bAcc.available_balance,
      relatedId,
      `Escrow released on return of ${listingTitle}`,
      `${idempotencyKey}_borrower`
    );
  }

  const totalOwnerCredit = actualRelease + lendBonus;
  if (totalOwnerCredit > 0) {
    const oAcc = ensureWallet(ownerId);
    const nextOAvail = oAcc.available_balance + totalOwnerCredit;
    const nextOEarned = oAcc.total_earned + totalOwnerCredit;

    db.prepare(
      "UPDATE credit_accounts SET available_balance = ?, total_earned = ?, updated_at = datetime('now') WHERE user_id = ?"
    ).run(nextOAvail, nextOEarned, ownerId);

    db.prepare(
      `INSERT INTO ledger_transactions
       (user_id, tx_type, direction, amount, balance_after, related_type, related_id, description, idempotency_key)
       VALUES (?, 'EARN', 'CREDIT', ?, ?, 'EXCHANGE', ?, ?, ?)`
    ).run(
      ownerId,
      totalOwnerCredit,
      nextOAvail,
      relatedId,
      `Earned ${actualRelease} escrow + ${lendBonus} lend reward for ${listingTitle}`,
      `${idempotencyKey}_owner`
    );

    notifyUser({
      userId: ownerId,
      category: 'wallet',
      title: `+${totalOwnerCredit} Campus Credits earned`,
      body: `Return confirmed for ${listingTitle}. Escrow and lending reward posted.`,
      link: '/wallet',
      dedupeKey: `notif_${idempotencyKey}_owner`,
    });
  }
}

/**
 * Refunds held escrow back to borrower's available_balance (e.g. cancelled before pickup or dispute refund).
 */
export function refundEscrowToBorrower({ borrowerId, amount, relatedId, description, idempotencyKey }) {
  if (amount <= 0) return;
  if (hasIdempotencyKey(idempotencyKey)) return;

  const acc = ensureWallet(borrowerId);
  const refundAmt = Math.min(acc.held_balance, amount);
  if (refundAmt <= 0) return;

  const nextAvail = acc.available_balance + refundAmt;
  const nextHeld = acc.held_balance - refundAmt;

  db.prepare(
    "UPDATE credit_accounts SET available_balance = ?, held_balance = ?, updated_at = datetime('now') WHERE user_id = ?"
  ).run(nextAvail, nextHeld, borrowerId);

  db.prepare(
    `INSERT INTO ledger_transactions
     (user_id, tx_type, direction, amount, balance_after, related_type, related_id, description, idempotency_key)
     VALUES (?, 'REFUND', 'CREDIT', ?, ?, 'EXCHANGE', ?, ?, ?)`
  ).run(borrowerId, refundAmt, nextAvail, relatedId, description, idempotencyKey);

  notifyUser({
    userId: borrowerId,
    category: 'wallet',
    title: `${refundAmt} credits refunded`,
    body: description,
    link: '/wallet',
    dedupeKey: `notif_${idempotencyKey}`,
  });
}

export function awardCredits({ userId, amount, relatedType, relatedId, description, idempotencyKey }) {
  if (amount <= 0) return;
  if (hasIdempotencyKey(idempotencyKey)) return;

  const acc = ensureWallet(userId);
  const nextAvail = acc.available_balance + amount;
  const nextEarned = acc.total_earned + amount;

  db.prepare(
    "UPDATE credit_accounts SET available_balance = ?, total_earned = ?, updated_at = datetime('now') WHERE user_id = ?"
  ).run(nextAvail, nextEarned, userId);

  db.prepare(
    `INSERT INTO ledger_transactions
     (user_id, tx_type, direction, amount, balance_after, related_type, related_id, description, idempotency_key)
     VALUES (?, 'EARN', 'CREDIT', ?, ?, ?, ?, ?, ?)`
  ).run(userId, amount, nextAvail, relatedType, relatedId, description, idempotencyKey);

  notifyUser({
    userId,
    category: 'wallet',
    title: `+${amount} Campus Credits earned`,
    body: description,
    link: '/wallet',
    dedupeKey: `notif_${idempotencyKey}`,
  });
}

export function spendCredits({ userId, amount, relatedType, relatedId, description, idempotencyKey }) {
  if (amount <= 0) return;
  if (hasIdempotencyKey(idempotencyKey)) return;

  const acc = ensureWallet(userId);
  if (acc.available_balance < amount) {
    throw new Error(`Insufficient Campus Credits (${acc.available_balance} available, ${amount} required).`);
  }

  const nextAvail = acc.available_balance - amount;
  const nextSpent = acc.total_spent + amount;

  db.prepare(
    "UPDATE credit_accounts SET available_balance = ?, total_spent = ?, updated_at = datetime('now') WHERE user_id = ?"
  ).run(nextAvail, nextSpent, userId);

  db.prepare(
    `INSERT INTO ledger_transactions
     (user_id, tx_type, direction, amount, balance_after, related_type, related_id, description, idempotency_key)
     VALUES (?, 'SPEND', 'DEBIT', ?, ?, ?, ?, ?, ?)`
  ).run(userId, amount, nextAvail, relatedType, relatedId, description, idempotencyKey);

  notifyUser({
    userId,
    category: 'wallet',
    title: `${amount} credits spent`,
    body: description,
    link: '/wallet',
    dedupeKey: `notif_${idempotencyKey}`,
  });
}

export function adminAdjustCredits({ userId, deltaAmount, txType = 'ADJUSTMENT', description, adminId }) {
  const acc = ensureWallet(userId);
  const nextAvail = acc.available_balance + deltaAmount;
  if (nextAvail < 0) {
    throw new Error('Adjustment would result in a negative balance.');
  }
  const direction = deltaAmount >= 0 ? 'CREDIT' : 'DEBIT';
  const absAmt = Math.abs(deltaAmount);
  const nextEarned = deltaAmount > 0 ? acc.total_earned + absAmt : acc.total_earned;
  const nextSpent = deltaAmount < 0 ? acc.total_spent + absAmt : acc.total_spent;

  db.prepare(
    "UPDATE credit_accounts SET available_balance = ?, total_earned = ?, total_spent = ?, updated_at = datetime('now') WHERE user_id = ?"
  ).run(nextAvail, nextEarned, nextSpent, userId);

  const key = `admin_adj_${adminId}_${userId}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  db.prepare(
    `INSERT INTO ledger_transactions
     (user_id, tx_type, direction, amount, balance_after, related_type, related_id, description, idempotency_key)
     VALUES (?, ?, ?, ?, ?, 'ADMIN', ?, ?, ?)`
  ).run(userId, txType, direction, absAmt, nextAvail, adminId, description, key);

  notifyUser({
    userId,
    category: 'wallet',
    title: `Wallet ${deltaAmount >= 0 ? 'credited' : 'adjusted'} (${deltaAmount >= 0 ? '+' : ''}${deltaAmount})`,
    body: description,
    link: '/wallet',
  });
}
