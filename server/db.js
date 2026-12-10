import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'campusshare.db');
export const db = new DatabaseSync(dbPath);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(derived, 'hex'));
}

function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      initials TEXT NOT NULL,
      major TEXT NOT NULL,
      grad_year TEXT NOT NULL,
      bio TEXT NOT NULL DEFAULT '',
      campus_zone TEXT NOT NULL DEFAULT 'SIT Central Library',
      verified_edu INTEGER NOT NULL DEFAULT 1,
      email_alerts INTEGER NOT NULL DEFAULT 1,
      show_major INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS listings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('resource', 'skill')),
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available', 'borrowed', 'paused')),
      pickup_zone TEXT NOT NULL,
      zone_code TEXT NOT NULL,
      condition TEXT,
      loan_days INTEGER,
      image_url TEXT,
      care_notes TEXT,
      session_minutes INTEGER,
      format TEXT,
      level TEXT,
      topics TEXT,
      availability_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'confirmed', 'completed', 'declined', 'cancelled')),
      proposed_window TEXT NOT NULL,
      handoff_spot TEXT NOT NULL,
      handoff_code TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS bookmarks (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, listing_id)
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
      listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
      reviewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reviewee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      note TEXT NOT NULL,
      helpful_tag TEXT NOT NULL DEFAULT 'Smooth handoff',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(request_id, reviewer_id)
    );
  `);

  ensureColumn('users', 'email_alerts', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('users', 'show_major', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumn('users', 'role', "TEXT NOT NULL DEFAULT 'student'");
  ensureColumn('users', 'status', "TEXT NOT NULL DEFAULT 'active'");
  ensureColumn('users', 'wanted_skills', "TEXT NOT NULL DEFAULT '[]'");
  ensureColumn('users', 'subject_interests', "TEXT NOT NULL DEFAULT '[]'");

  ensureColumn('listings', 'credit_cost', 'INTEGER NOT NULL DEFAULT 15');
  ensureColumn('listings', 'min_reliability', 'INTEGER NOT NULL DEFAULT 0');

  ensureColumn('requests', 'gear_state', "TEXT NOT NULL DEFAULT 'REQUESTED'");
  ensureColumn('requests', 'due_at', 'TEXT');
  ensureColumn('requests', 'checked_out_at', 'TEXT');
  ensureColumn('requests', 'returned_at', 'TEXT');
  ensureColumn('requests', 'escrow_amount', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('requests', 'extension_approved', 'INTEGER NOT NULL DEFAULT 0');

  initExtendedSchema();
}

function initExtendedSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS credit_accounts (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      available_balance INTEGER NOT NULL DEFAULT 100 CHECK(available_balance >= 0),
      held_balance INTEGER NOT NULL DEFAULT 0 CHECK(held_balance >= 0),
      total_earned INTEGER NOT NULL DEFAULT 100,
      total_spent INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ledger_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tx_type TEXT NOT NULL CHECK(tx_type IN ('EARN', 'SPEND', 'ESCROW_HOLD', 'ESCROW_RELEASE', 'REFUND', 'PENALTY', 'ADJUSTMENT')),
      direction TEXT NOT NULL CHECK(direction IN ('CREDIT', 'DEBIT', 'HOLD', 'RELEASE')),
      amount INTEGER NOT NULL CHECK(amount >= 0),
      balance_after INTEGER NOT NULL,
      related_type TEXT,
      related_id INTEGER,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'POSTED',
      idempotency_key TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS handover_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
      action_type TEXT NOT NULL CHECK(action_type IN ('pickup', 'return')),
      token TEXT NOT NULL UNIQUE,
      pin_code TEXT NOT NULL,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS condition_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
      stage TEXT NOT NULL CHECK(stage IN ('pickup', 'return')),
      condition_grade TEXT NOT NULL CHECK(condition_grade IN ('Excellent', 'Good', 'Fair', 'Damaged')),
      scratches_notes TEXT NOT NULL DEFAULT '',
      missing_components TEXT NOT NULL DEFAULT '',
      component_count INTEGER NOT NULL DEFAULT 1,
      accessories TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      photo_note TEXT NOT NULL DEFAULT '',
      submitted_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sos_tickets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tutor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      subject TEXT NOT NULL,
      topics TEXT NOT NULL DEFAULT '[]',
      duration_minutes INTEGER NOT NULL DEFAULT 15,
      credit_reward INTEGER NOT NULL DEFAULT 20,
      is_priority INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'CLAIMED', 'IN_PROGRESS', 'RESOLVED', 'EXPIRED', 'CANCELLED')),
      sprint_started_at TEXT,
      sprint_ends_at TEXT,
      resolved_at TEXT,
      requester_confirmed INTEGER NOT NULL DEFAULT 0,
      tutor_completed INTEGER NOT NULL DEFAULT 0,
      feedback_note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sos_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_id INTEGER NOT NULL REFERENCES sos_tickets(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sos_scratchpads (
      ticket_id INTEGER PRIMARY KEY REFERENCES sos_tickets(id) ON DELETE CASCADE,
      content TEXT NOT NULL DEFAULT '',
      updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS subject_badges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      topic TEXT NOT NULL,
      badge_name TEXT NOT NULL,
      resolved_count INTEGER NOT NULL DEFAULT 0,
      earned_at TEXT,
      UNIQUE(user_id, topic)
    );

    CREATE TABLE IF NOT EXISTS availability_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day_of_week TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      campus_spot TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      request_id INTEGER REFERENCES requests(id) ON DELETE SET NULL,
      organizer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      participant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('pickup', 'return', 'skill', 'sos')),
      title TEXT NOT NULL,
      scheduled_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      location TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'CONFIRMED' CHECK(status IN ('PENDING', 'CONFIRMED', 'RESCHEDULE_REQUESTED', 'CANCELLED', 'COMPLETED')),
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      link TEXT NOT NULL DEFAULT '/dashboard',
      is_read INTEGER NOT NULL DEFAULT 0,
      dedupe_key TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS recommendation_dismissals (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_key TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, target_key)
    );

    CREATE TABLE IF NOT EXISTS disputes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reference_type TEXT NOT NULL CHECK(reference_type IN ('exchange', 'sos')),
      reference_id INTEGER NOT NULL,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      against_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN', 'UNDER_REVIEW', 'AWAITING_INFORMATION', 'RESOLVED', 'REJECTED', 'CLOSED')),
      moderator_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      resolution_notes TEXT NOT NULL DEFAULT '',
      escrow_decision TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS dispute_evidence (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      dispute_id INTEGER NOT NULL REFERENCES disputes(id) ON DELETE CASCADE,
      submitted_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      note TEXT NOT NULL,
      evidence_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      admin_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id INTEGER,
      reason TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_ledger_user ON ledger_transactions(user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sos_status ON sos_tickets(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_appt_user ON appointments(organizer_id, participant_id, scheduled_date);
    CREATE INDEX IF NOT EXISTS idx_disputes_status ON disputes(status, created_at DESC);
  `);
}

function migrateLegacySeedRecords() {
  // Safely upgrade previously seeded fictional demo accounts (IDs 1-5) to SIT Valachil demo identities
  // without touching any real user-created accounts or listings.
  const legacyUser = db.prepare("SELECT id FROM users WHERE email = 'maya.chen@alder.edu'").get();
  if (!legacyUser) return;

  const updUser = db.prepare(
    'UPDATE users SET name = ?, email = ?, initials = ?, major = ?, grad_year = ?, bio = ?, campus_zone = ? WHERE id = ? AND email = ?'
  );
  updUser.run(
    'Arjun Shetty',
    'arjun.shetty@sit-demo.edu',
    'AS',
    'Computer Science & Engineering',
    '3rd Year · B.E.',
    '6th sem CSE student at SIT Valachil. Happy to lend my Arduino starter kit between lab weeks and help juniors with Python or Java.',
    'CSE Block',
    1,
    'maya.chen@alder.edu'
  );
  updUser.run(
    'Ananya Shetty',
    'ananya.shetty@sit-demo.edu',
    'AN',
    'Computer Science & Engineering',
    '4th Year · B.E.',
    'Final-year CSE student interested in UI/UX and frontend web development. Usually around the SIT Central Library after 3 PM.',
    'SIT Central Library',
    2,
    'j.ortiz@alder.edu'
  );
  updUser.run(
    'Rohan Bhat',
    'rohan.bhat@sit-demo.edu',
    'RB',
    'Electronics & Communication',
    '3rd Year · B.E.',
    'Regular at the ECE electronics lab. Glad to lend my digital multimeter, breadboard kit, or help debug circuits.',
    'ECE & Makerspace Lab',
    3,
    'priya.nair@alder.edu'
  );
  updUser.run(
    'Pooja Rao',
    'pooja.rao@sit-demo.edu',
    'PR',
    'Information Science & Engineering',
    '3rd Year · B.E.',
    'Working on DBMS and Java backend mini-projects. Available between afternoon classes for SQL or calculator loan.',
    'Main Academic Block',
    4,
    'theo.l@alder.edu'
  );
  updUser.run(
    'Nikhil Poojary',
    'nikhil.poojary@sit-demo.edu',
    'NP',
    'Computer Science & Engineering',
    '2nd Year · B.E.',
    'Interested in networking tools, C programming, and club video editing. Happy to share Cat6 lab cables and notes.',
    'Valachil Campus',
    5,
    's.haddad@alder.edu'
  );

  // Update seeded demo listings (IDs 1-11) cleanly if they still hold legacy titles
  const updListing = db.prepare(`
    UPDATE listings
    SET owner_id = ?, type = ?, title = ?, category = ?, description = ?, status = ?,
        pickup_zone = ?, zone_code = ?, condition = ?, loan_days = ?, image_url = ?, care_notes = ?,
        session_minutes = ?, format = ?, level = ?, topics = ?, availability_note = ?
    WHERE id = ?
  `);

  updListing.run(
    1, 'resource', 'Arduino Uno R3 + Jumper Wires Kit', 'Lab & Electronics',
    'Standard Arduino Uno R3 board with USB Type-B cable and male-to-male jumper wires for embedded mini-projects and microcontroller lab prep.',
    'available', 'CSE Block · 2nd Floor Lab', 'CSE-204', 'Like New', 5, '/images/gear-arduino.jpg',
    'Please return the USB cable neatly coiled inside the ESD sleeve.',
    null, null, null, null, null, 1
  );
  updListing.run(
    4, 'resource', 'Casio FX-82MS Scientific Calculator', 'Calculators & Study Gear',
    'Reliable non-programmable scientific calculator permitted in VTU semester exams. Fresh battery installed—helpful if you forgot yours on test morning.',
    'available', 'SIT Central Library · Reading Room', 'LIB-101', 'Gently Used', 4, '/images/gear-calculator.jpg',
    'Keep the slide-on protective cover attached in your bag.',
    null, null, null, null, null, 2
  );
  updListing.run(
    3, 'resource', 'Digital Multimeter + Probes & Resistor Pack', 'Lab & Electronics',
    'Compact handheld digital multimeter with red/black test leads and continuity buzzer for checking breadboard circuits, voltage rails, and LEDs.',
    'available', 'ECE & Makerspace Lab', 'ECE-108', 'Gently Used', 4, '/images/gear-multimeter.jpg',
    'Turn the dial back to OFF after measuring so the 9V battery lasts.',
    null, null, null, null, null, 3
  );
  updListing.run(
    3, 'resource', '830-Point Solderless Breadboard + Components', 'Lab & Electronics',
    'Full-size 830-tie-point solderless breadboard along with common 220Ω/1kΩ/10kΩ resistors, push buttons, and LEDs for basic digital electronics labs.',
    'borrowed', 'ECE & Makerspace Lab', 'ECE-108', 'Field-Tested', 4, '/images/gear-breadboard.jpg',
    'Avoid forcing thick solid-core wires larger than 22 AWG into the tie points.',
    null, null, null, null, null, 4
  );
  updListing.run(
    5, 'resource', 'Cat6 Ethernet Patch Cables + CN Reference Notes', 'Networking & Textbooks',
    'Two tested Cat6 RJ45 patch cables and spiral-bound Computer Networks socket-programming notes useful for 5th-sem CN lab assignments.',
    'available', 'CSE Block · 2nd Floor Lab', 'CSE-204', 'Gently Used', 7, '/images/gear-networking.jpg',
    'Do not bend the RJ45 latch clips sharply when packing.',
    null, null, null, null, null, 5
  );
  updListing.run(
    1, 'skill', 'Python Programming & Problem Solving', 'Python Programming',
    '1-on-1 walkthroughs on Python lists, dictionaries, recursion, and lab assignment debugging for 1st and 2nd-year CSE/ISE students.',
    'available', 'CSE Block · 2nd Floor Lab', 'CSE-204', null, null, null, null,
    45, 'In-person · Lab Bench', 'Introductory',
    JSON.stringify(['Data Structures', 'File Handling', 'Lab Debugging']), 'Tue & Thu 4:00–5:30 PM', 6
  );
  updListing.run(
    2, 'skill', 'UI/UX Design & Wireframing Basics', 'UI/UX Design',
    'Practical session on layout spacing, typography hierarchy, and clean Figma wireframes before your mini-project or hackathon demo.',
    'available', 'SIT Central Library · Reading Room', 'LIB-101', null, null, null, null,
    40, 'In-person · Laptop Table', 'Introductory',
    JSON.stringify(['Wireframing', 'Typography', 'Design Critique']), 'Mon & Wed 3:30–5:00 PM', 7
  );
  updListing.run(
    2, 'skill', 'Web Development (HTML, CSS & React)', 'Web Development',
    'Hands-on help with responsive CSS grids, React state, and connecting frontend forms to REST APIs for semester web technology projects.',
    'available', 'Main Academic Block · Atrium', 'SIT-MAIN', null, null, null, null,
    45, 'In-person or Video', 'Intermediate',
    JSON.stringify(['Responsive CSS', 'React Hooks', 'API Integration']), 'Wed & Fri afternoons', 8
  );
  updListing.run(
    4, 'skill', 'Database Management (SQL & Schema Design)', 'Database Management',
    'Review ER diagrams, 3NF normalization, foreign-key constraints, and SQL joins for 5th-sem DBMS lab exams and project schemas.',
    'available', 'Main Academic Block · Atrium', 'SIT-MAIN', null, null, null, null,
    45, 'In-person · Study Table', 'Intermediate',
    JSON.stringify(['SQL Joins', 'Normalization', 'ER Diagrams']), 'Tue & Fri 1:30–3:30 PM', 9
  );
  updListing.run(
    5, 'skill', 'C Programming & Pointers Clinic', 'C Programming',
    'Step-by-step tracing of pointers, arrays, structs, and linked lists on paper and GCC so C lab programs compile cleanly without segfaults.',
    'available', 'Valachil Campus · Courtyard', 'SIT-YARD', null, null, null, null,
    40, 'In-person · Campus Table', 'Introductory',
    JSON.stringify(['Pointers', 'Linked Lists', 'Memory Tracing']), 'Thu mornings & Sat 11:00 AM', 10
  );
  updListing.run(
    1, 'skill', 'Java OOP & Engineering Mathematics Review', 'Java & Mathematics',
    'Clear explanation of Java classes, inheritance, exception handling, plus linear algebra and Laplace transform practice problems.',
    'available', 'SIT Central Library · Reading Room', 'LIB-101', null, null, null, null,
    45, 'In-person · Library Desk', 'All Levels',
    JSON.stringify(['Java OOP', 'Linear Algebra', 'Exam Prep']), 'Mon & Thu 4:15–5:45 PM', 11
  );

  // Update legacy request spots/notes for seeded requests 1-5
  db.prepare("UPDATE requests SET handoff_spot = 'ECE & Makerspace Lab', note = 'Need the breadboard for Friday digital electronics lab demo.' WHERE id = 1").run();
  db.prepare("UPDATE requests SET handoff_spot = 'SIT Central Library · Reading Room', note = 'Bringing my mini-project prototype wireframes to review spacing and form flow.' WHERE id = 2").run();
  db.prepare("UPDATE requests SET handoff_spot = 'ECE & Makerspace Lab', note = 'Testing ultrasonic sensor circuit for our IoT mini-project this weekend.' WHERE id = 3").run();
  db.prepare("UPDATE requests SET handoff_spot = 'CSE Block · 2nd Floor Lab', note = 'Need help debugging recursion base cases in Python assignment 3.' WHERE id = 4").run();
  db.prepare("UPDATE requests SET handoff_spot = 'CSE Block · 2nd Floor Lab', note = 'Used the Arduino Uno for our line-follower bot test. Returned with USB cable intact.' WHERE id = 5").run();

  db.prepare("UPDATE messages SET body = 'Hi Rohan—is 4:15 PM near the ECE lab still good for picking up the breadboard?' WHERE id = 1").run();
  db.prepare("UPDATE messages SET body = 'Yes, I just wrapped up lab. Meet near the ECE lab notice board.' WHERE id = 2").run();
  db.prepare("UPDATE messages SET body = 'Happy to review your wireframes tomorrow at the library reading room.' WHERE id = 3").run();
  db.prepare("UPDATE messages SET body = 'Hi Arjun, can we meet near CSE 2nd floor after 12:50 class?' WHERE id = 4").run();
  db.prepare("UPDATE reviews SET note = 'Board and USB cable were in great condition. Quick handoff right outside the CSE lab.' WHERE id = 1").run();
}

export function seedIfEmpty() {
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM users').get();
  if (countRow.count > 0) {
    migrateLegacySeedRecords();
    const revCount = db.prepare('SELECT COUNT(*) AS count FROM reviews').get().count;
    if (revCount === 0) {
      const completedReq = db.prepare("SELECT * FROM requests WHERE status = 'completed' LIMIT 1").get();
      if (completedReq) {
        db.prepare(
          `INSERT OR IGNORE INTO reviews (request_id, listing_id, reviewer_id, reviewee_id, note, helpful_tag, created_at)
           VALUES (?, ?, ?, ?, ?, ?, datetime('now', '-4 days'))`
        ).run(
          completedReq.id,
          completedReq.listing_id,
          completedReq.requester_id,
          completedReq.owner_id,
          'Board and USB cable were in great condition. Quick handoff right outside the CSE lab.',
          'Well cared for'
        );
      }
    }
    return;
  }

  const insertUser = db.prepare(`
    INSERT INTO users (name, email, password_hash, initials, major, grad_year, bio, campus_zone, verified_edu)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const demoPass = hashPassword('campus2026');

  const u1 = insertUser.run(
    'Arjun Shetty',
    'arjun.shetty@sit-demo.edu',
    demoPass,
    'AS',
    'Computer Science & Engineering',
    '3rd Year · B.E.',
    '6th sem CSE student at SIT Valachil. Happy to lend my Arduino starter kit between lab weeks and help juniors with Python or Java.',
    'CSE Block'
  ).lastInsertRowid;

  const u2 = insertUser.run(
    'Ananya Shetty',
    'ananya.shetty@sit-demo.edu',
    demoPass,
    'AN',
    'Computer Science & Engineering',
    '4th Year · B.E.',
    'Final-year CSE student interested in UI/UX and frontend web development. Usually around the SIT Central Library after 3 PM.',
    'SIT Central Library'
  ).lastInsertRowid;

  const u3 = insertUser.run(
    'Rohan Bhat',
    'rohan.bhat@sit-demo.edu',
    demoPass,
    'RB',
    'Electronics & Communication',
    '3rd Year · B.E.',
    'Regular at the ECE electronics lab. Glad to lend my digital multimeter, breadboard kit, or help debug circuits.',
    'ECE & Makerspace Lab'
  ).lastInsertRowid;

  const u4 = insertUser.run(
    'Pooja Rao',
    'pooja.rao@sit-demo.edu',
    demoPass,
    'PR',
    'Information Science & Engineering',
    '3rd Year · B.E.',
    'Working on DBMS and Java backend mini-projects. Available between afternoon classes for SQL help or calculator loan.',
    'Main Academic Block'
  ).lastInsertRowid;

  const u5 = insertUser.run(
    'Nikhil Poojary',
    'nikhil.poojary@sit-demo.edu',
    demoPass,
    'NP',
    'Computer Science & Engineering',
    '2nd Year · B.E.',
    'Interested in networking tools, C programming, and club video editing. Happy to share Cat6 lab cables and notes.',
    'Valachil Campus'
  ).lastInsertRowid;

  const insertListing = db.prepare(`
    INSERT INTO listings (
      owner_id, type, title, category, description, status, pickup_zone, zone_code,
      condition, loan_days, image_url, care_notes,
      session_minutes, format, level, topics, availability_note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const l1 = insertListing.run(
    u1,
    'resource',
    'Arduino Uno R3 + Jumper Wires Kit',
    'Lab & Electronics',
    'Standard Arduino Uno R3 board with USB Type-B cable and male-to-male jumper wires for embedded mini-projects and microcontroller lab prep.',
    'available',
    'CSE Block · 2nd Floor Lab',
    'CSE-204',
    'Like New',
    5,
    '/images/gear-arduino.jpg',
    'Please return the USB cable neatly coiled inside the ESD sleeve.',
    null, null, null, null, null
  ).lastInsertRowid;

  const l2 = insertListing.run(
    u4,
    'resource',
    'Casio FX-82MS Scientific Calculator',
    'Calculators & Study Gear',
    'Reliable non-programmable scientific calculator permitted in VTU semester exams. Fresh battery installed—helpful if you forgot yours on test morning.',
    'available',
    'SIT Central Library · Reading Room',
    'LIB-101',
    'Gently Used',
    4,
    '/images/gear-calculator.jpg',
    'Keep the slide-on protective cover attached in your bag.',
    null, null, null, null, null
  ).lastInsertRowid;

  const l3 = insertListing.run(
    u3,
    'resource',
    'Digital Multimeter + Probes & Resistor Pack',
    'Lab & Electronics',
    'Compact handheld digital multimeter with red/black test leads and continuity buzzer for checking breadboard circuits, voltage rails, and LEDs.',
    'available',
    'ECE & Makerspace Lab',
    'ECE-108',
    'Gently Used',
    4,
    '/images/gear-multimeter.jpg',
    'Turn the dial back to OFF after measuring so the 9V battery lasts.',
    null, null, null, null, null
  ).lastInsertRowid;

  const l4 = insertListing.run(
    u3,
    'resource',
    '830-Point Solderless Breadboard + Components',
    'Lab & Electronics',
    'Full-size 830-tie-point solderless breadboard along with common 220Ω/1kΩ/10kΩ resistors, push buttons, and LEDs for basic digital electronics labs.',
    'borrowed',
    'ECE & Makerspace Lab',
    'ECE-108',
    'Field-Tested',
    4,
    '/images/gear-breadboard.jpg',
    'Avoid forcing thick solid-core wires larger than 22 AWG into the tie points.',
    null, null, null, null, null
  ).lastInsertRowid;

  const l5 = insertListing.run(
    u5,
    'resource',
    'Cat6 Ethernet Patch Cables + CN Reference Notes',
    'Networking & Textbooks',
    'Two tested Cat6 RJ45 patch cables and spiral-bound Computer Networks socket-programming notes useful for 5th-sem CN lab assignments.',
    'available',
    'CSE Block · 2nd Floor Lab',
    'CSE-204',
    'Gently Used',
    7,
    '/images/gear-networking.jpg',
    'Do not bend the RJ45 latch clips sharply when packing.',
    null, null, null, null, null
  ).lastInsertRowid;

  const l6 = insertListing.run(
    u1,
    'skill',
    'Python Programming & Problem Solving',
    'Python Programming',
    '1-on-1 walkthroughs on Python lists, dictionaries, recursion, and lab assignment debugging for 1st and 2nd-year CSE/ISE students.',
    'available',
    'CSE Block · 2nd Floor Lab',
    'CSE-204',
    null, null, null, null,
    45,
    'In-person · Lab Bench',
    'Introductory',
    JSON.stringify(['Data Structures', 'File Handling', 'Lab Debugging']),
    'Tue & Thu 4:00–5:30 PM'
  ).lastInsertRowid;

  const l7 = insertListing.run(
    u2,
    'skill',
    'UI/UX Design & Wireframing Basics',
    'UI/UX Design',
    'Practical session on layout spacing, typography hierarchy, and clean Figma wireframes before your mini-project or hackathon demo.',
    'available',
    'SIT Central Library · Reading Room',
    'LIB-101',
    null, null, null, null,
    40,
    'In-person · Laptop Table',
    'Introductory',
    JSON.stringify(['Wireframing', 'Typography', 'Design Critique']),
    'Mon & Wed 3:30–5:00 PM'
  ).lastInsertRowid;

  const l8 = insertListing.run(
    u2,
    'skill',
    'Web Development (HTML, CSS & React)',
    'Web Development',
    'Hands-on help with responsive CSS grids, React state, and connecting frontend forms to REST APIs for semester web technology projects.',
    'available',
    'Main Academic Block · Atrium',
    'SIT-MAIN',
    null, null, null, null,
    45,
    'In-person or Video',
    'Intermediate',
    JSON.stringify(['Responsive CSS', 'React Hooks', 'API Integration']),
    'Wed & Fri afternoons'
  ).lastInsertRowid;

  const l9 = insertListing.run(
    u4,
    'skill',
    'Database Management (SQL & Schema Design)',
    'Database Management',
    'Review ER diagrams, 3NF normalization, foreign-key constraints, and SQL joins for 5th-sem DBMS lab exams and project schemas.',
    'available',
    'Main Academic Block · Atrium',
    'SIT-MAIN',
    null, null, null, null,
    45,
    'In-person · Study Table',
    'Intermediate',
    JSON.stringify(['SQL Joins', 'Normalization', 'ER Diagrams']),
    'Tue & Fri 1:30–3:30 PM'
  ).lastInsertRowid;

  const l10 = insertListing.run(
    u5,
    'skill',
    'C Programming & Pointers Clinic',
    'C Programming',
    'Step-by-step tracing of pointers, arrays, structs, and linked lists on paper and GCC so C lab programs compile cleanly without segfaults.',
    'available',
    'Valachil Campus · Courtyard',
    'SIT-YARD',
    null, null, null, null,
    40,
    'In-person · Campus Table',
    'Introductory',
    JSON.stringify(['Pointers', 'Linked Lists', 'Memory Tracing']),
    'Thu mornings & Sat 11:00 AM'
  ).lastInsertRowid;

  const l11 = insertListing.run(
    u1,
    'skill',
    'Java OOP & Engineering Mathematics Review',
    'Java & Mathematics',
    'Clear explanation of Java classes, inheritance, exception handling, plus linear algebra and Laplace transform practice problems.',
    'available',
    'SIT Central Library · Reading Room',
    'LIB-101',
    null, null, null, null,
    45,
    'In-person · Library Desk',
    'All Levels',
    JSON.stringify(['Java OOP', 'Linear Algebra', 'Exam Prep']),
    'Mon & Thu 4:15–5:45 PM'
  ).lastInsertRowid;

  const insertReq = db.prepare(`
    INSERT INTO requests (listing_id, requester_id, owner_id, status, proposed_window, handoff_spot, handoff_code, note)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const r1 = insertReq.run(
    l4, u1, u3, 'confirmed',
    'Today · 4:15 PM – Thu 5:00 PM',
    'ECE & Makerspace Lab',
    'CS-418',
    'Need the breadboard for Friday digital electronics lab demo.'
  ).lastInsertRowid;

  const r2 = insertReq.run(
    l7, u1, u2, 'confirmed',
    'Tomorrow · 2:30 PM (40 min)',
    'SIT Central Library · Reading Room',
    'CS-502',
    'Bringing my mini-project prototype wireframes to review spacing and form flow.'
  ).lastInsertRowid;

  const r3 = insertReq.run(
    l3, u4, u3, 'pending',
    'Thu · 1:00 PM – Mon 10:00 AM',
    'ECE & Makerspace Lab',
    'CS-619',
    'Testing ultrasonic sensor circuit for our IoT mini-project this weekend.'
  ).lastInsertRowid;

  const r4 = insertReq.run(
    l6, u5, u1, 'pending',
    'Thu · 4:00 PM (45 min)',
    'CSE Block · 2nd Floor Lab',
    'CS-624',
    'Need help debugging recursion base cases in Python assignment 3.'
  ).lastInsertRowid;

  const r5 = insertReq.run(
    l1, u4, u1, 'completed',
    'Last Week · Returned Tue 11:00 AM',
    'CSE Block · 2nd Floor Lab',
    'CS-309',
    'Used the Arduino Uno for our line-follower bot test. Returned with USB cable intact.'
  ).lastInsertRowid;

  db.prepare("UPDATE requests SET created_at = datetime('now', '-3 hours'), updated_at = datetime('now', '-35 minutes') WHERE id = ?").run(r1);
  db.prepare("UPDATE requests SET created_at = datetime('now', '-1 day'), updated_at = datetime('now', '-2 hours') WHERE id = ?").run(r2);
  db.prepare("UPDATE requests SET created_at = datetime('now', '-5 hours'), updated_at = datetime('now', '-4 hours') WHERE id = ?").run(r3);
  db.prepare("UPDATE requests SET created_at = datetime('now', '-1 day'), updated_at = datetime('now', '-1 day') WHERE id = ?").run(r4);
  db.prepare("UPDATE requests SET created_at = datetime('now', '-6 days'), updated_at = datetime('now', '-4 days') WHERE id = ?").run(r5);

  const insertMsg = db.prepare(`
    INSERT INTO messages (request_id, sender_id, body, created_at)
    VALUES (?, ?, ?, ?)
  `);

  insertMsg.run(r1, u1, 'Hi Rohan—is 4:15 PM near the ECE lab still good for picking up the breadboard?', db.prepare("SELECT datetime('now', '-2 hours') AS t").get().t);
  insertMsg.run(r1, u3, 'Yes, I just wrapped up lab. Meet near the ECE lab notice board.', db.prepare("SELECT datetime('now', '-35 minutes') AS t").get().t);
  insertMsg.run(r2, u2, 'Happy to review your wireframes tomorrow at the library reading room.', db.prepare("SELECT datetime('now', '-2 hours') AS t").get().t);
  insertMsg.run(r4, u5, 'Hi Arjun, can we meet near CSE 2nd floor after 12:50 class?', db.prepare("SELECT datetime('now', '-4 hours') AS t").get().t);

  db.prepare('INSERT INTO bookmarks (user_id, listing_id) VALUES (?, ?)').run(u1, l2);
  db.prepare('INSERT INTO bookmarks (user_id, listing_id) VALUES (?, ?)').run(u1, l9);

  db.prepare(
    `INSERT INTO reviews (request_id, listing_id, reviewer_id, reviewee_id, note, helpful_tag, created_at)
     VALUES (?, ?, ?, ?, ?, ?, datetime('now', '-4 days'))`
  ).run(
    r5,
    l1,
    u4,
    u1,
    'Board and USB cable were in great condition. Quick handoff right outside the CSE lab.',
    'Well cared for'
  );

  seedExtendedFeatures();
}

function seedExtendedFeatures() {
  // 1. Ensure one dedicated SIT moderator/admin account exists (not part of ordinary student demo switch)
  const adminExists = db.prepare("SELECT id FROM users WHERE email = 'moderator@sit-demo.edu'").get();
  if (!adminExists) {
    db.prepare(
      `INSERT INTO users (name, email, password_hash, initials, major, grad_year, bio, campus_zone, verified_edu, role, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'admin', 'active')`
    ).run(
      'Dr. Kavitha Rao',
      'moderator@sit-demo.edu',
      hashPassword('sit-admin-2026'),
      'KR',
      'Faculty Coordinator · CSE',
      'Faculty',
      'CampusShare moderation and student exchange oversight at SIT Valachil.',
      'Main Academic Block'
    );
  }

  // 2. Backfill student preferences & listing reliability/credit thresholds cleanly if unset
  db.prepare("UPDATE users SET wanted_skills = ?, subject_interests = ? WHERE id = 1 AND wanted_skills = '[]'").run(
    JSON.stringify(['UI/UX Design', 'Database Management']),
    JSON.stringify(['Python Programming', 'Data Structures', 'Embedded Systems'])
  );
  db.prepare("UPDATE users SET wanted_skills = ?, subject_interests = ? WHERE id = 2 AND wanted_skills = '[]'").run(
    JSON.stringify(['Database Management', 'Python Programming']),
    JSON.stringify(['UI/UX Design', 'Web Development'])
  );
  db.prepare("UPDATE users SET wanted_skills = ?, subject_interests = ? WHERE id = 3 AND wanted_skills = '[]'").run(
    JSON.stringify(['C Programming', 'Web Development']),
    JSON.stringify(['Digital Electronics', 'Arduino', 'Computer Networks'])
  );
  db.prepare("UPDATE users SET wanted_skills = ?, subject_interests = ? WHERE id = 4 AND wanted_skills = '[]'").run(
    JSON.stringify(['Python Programming', 'UI/UX Design']),
    JSON.stringify(['Database Management', 'Java Programming'])
  );
  db.prepare("UPDATE users SET wanted_skills = ?, subject_interests = ? WHERE id = 5 AND wanted_skills = '[]'").run(
    JSON.stringify(['Java', 'Web Development']),
    JSON.stringify(['C Programming', 'Computer Networks'])
  );

  // Set listing credit costs & reliability gate for high-value multimeter & Arduino kit
  db.prepare("UPDATE listings SET credit_cost = 15, min_reliability = 80 WHERE id = 1 AND min_reliability = 0").run();
  db.prepare("UPDATE listings SET credit_cost = 10, min_reliability = 0 WHERE id = 2 AND credit_cost = 15").run();
  db.prepare("UPDATE listings SET credit_cost = 20, min_reliability = 85 WHERE id = 3 AND min_reliability = 0").run();
  db.prepare("UPDATE listings SET credit_cost = 15, min_reliability = 0 WHERE id = 4").run();
  db.prepare("UPDATE listings SET credit_cost = 10, min_reliability = 0 WHERE id = 5 AND credit_cost = 15").run();

  // Synchronize existing seeded requests with structured gear_state & due dates once
  db.prepare("UPDATE requests SET gear_state = 'CHECKED_OUT', checked_out_at = datetime('now', '-1 day'), due_at = datetime('now', '+2 days'), escrow_amount = 15 WHERE id = 1 AND gear_state = 'REQUESTED'").run();
  db.prepare("UPDATE requests SET gear_state = 'ESCROWED', escrow_amount = 0 WHERE id = 2 AND gear_state = 'REQUESTED'").run();
  db.prepare("UPDATE requests SET gear_state = 'REQUESTED', escrow_amount = 0 WHERE id = 3").run();
  db.prepare("UPDATE requests SET gear_state = 'REQUESTED', escrow_amount = 0 WHERE id = 4").run();
  db.prepare("UPDATE requests SET gear_state = 'RETURNED', checked_out_at = datetime('now', '-6 days'), returned_at = datetime('now', '-4 days'), due_at = datetime('now', '-3 days'), escrow_amount = 0 WHERE id = 5 AND gear_state = 'REQUESTED'").run();

  // 3. One-time credit wallet allocation for all users missing a wallet (never resets existing balances!)
  const allUsers = db.prepare('SELECT id, name FROM users').all();
  for (const u of allUsers) {
    const existingWallet = db.prepare('SELECT user_id FROM credit_accounts WHERE user_id = ?').get(u.id);
    if (!existingWallet) {
      const heldForUser1 = u.id === 1 ? 15 : 0;
      const avail = 100 - heldForUser1;
      db.prepare(
        'INSERT INTO credit_accounts (user_id, available_balance, held_balance, total_earned, total_spent) VALUES (?, ?, ?, 100, 0)'
      ).run(u.id, avail, heldForUser1);

      db.prepare(
        `INSERT OR IGNORE INTO ledger_transactions
         (user_id, tx_type, direction, amount, balance_after, related_type, related_id, description, idempotency_key, created_at)
         VALUES (?, 'EARN', 'CREDIT', 100, 100, 'SYSTEM', ?, 'Initial Campus Credits allocation upon SIT onboarding', ?, datetime('now', '-7 days'))`
      ).run(u.id, u.id, `init_alloc_${u.id}`);

      if (heldForUser1 > 0) {
        db.prepare(
          `INSERT OR IGNORE INTO ledger_transactions
           (user_id, tx_type, direction, amount, balance_after, related_type, related_id, description, idempotency_key, created_at)
           VALUES (?, 'ESCROW_HOLD', 'HOLD', 15, 85, 'EXCHANGE', 1, 'Escrow hold for Breadboard & Components (#CS-418)', ?, datetime('now', '-1 day'))`
        ).run(u.id, `seed_hold_${u.id}_1`);
      }
    }
  }

  // 4. Seed pickup & return condition records for existing completed/checked-out exchanges
  const condCount = db.prepare('SELECT COUNT(*) AS count FROM condition_records').get().count;
  if (condCount === 0) {
    db.prepare(
      `INSERT INTO condition_records (request_id, stage, condition_grade, scratches_notes, missing_components, component_count, accessories, notes, submitted_by, created_at)
       VALUES (1, 'pickup', 'Good', 'Minor wear along outer plastic rail', 'None', 4, 'Resistor strip, 12 jumper wires, 2 push buttons', 'Tested 5V rail continuity before handoff.', 1, datetime('now', '-1 day'))`
    ).run();
    db.prepare(
      `INSERT INTO condition_records (request_id, stage, condition_grade, scratches_notes, missing_components, component_count, accessories, notes, submitted_by, created_at)
       VALUES (5, 'pickup', 'Excellent', 'None', 'None', 2, 'Arduino Uno R3 + USB-B cable', 'Clean pins, bootloader blinking.', 4, datetime('now', '-6 days'))`
    ).run();
    db.prepare(
      `INSERT INTO condition_records (request_id, stage, condition_grade, scratches_notes, missing_components, component_count, accessories, notes, submitted_by, created_at)
       VALUES (5, 'return', 'Excellent', 'None', 'None', 2, 'Arduino Uno R3 + USB-B cable', 'Returned neatly inside ESD sleeve.', 1, datetime('now', '-4 days'))`
    ).run();
  }

  // 5. Seed SOS Doubt Sprints + completed history so topic badges & feed feel alive
  const sosCount = db.prepare('SELECT COUNT(*) AS count FROM sos_tickets').get().count;
  if (sosCount === 0) {
    const insertSos = db.prepare(`
      INSERT INTO sos_tickets (
        requester_id, tutor_id, title, description, subject, topics,
        duration_minutes, credit_reward, is_priority, status,
        sprint_started_at, sprint_ends_at, resolved_at, requester_confirmed, tutor_completed, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 15, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const s1 = insertSos.run(
      5, null,
      'AVL Tree Double Rotation (LR & RL) Trace Help',
      'Struggling to trace pointer updates during LR rotation for tomorrow’s Data Structures lab evaluation. Need a quick 15-min trace.',
      'Data Structures',
      JSON.stringify(['Data Structures']),
      20, 0, 'OPEN', null, null, null, 0, 0,
      new Date(Date.now() - 40 * 60000).toISOString(),
      new Date(Date.now() - 40 * 60000).toISOString()
    ).lastInsertRowid;
    db.prepare('INSERT INTO sos_scratchpads (ticket_id, content) VALUES (?, ?)').run(
      s1,
      '// Paste your rotation snippet or node structure here\nstruct Node { int key; struct Node *left, *right; int height; };'
    );

    const s2 = insertSos.run(
      3, null,
      'SQL 3NF Decomposition & Foreign Key Error in MySQL',
      'Getting errno 150 foreign key constraint incorrectly formed on our DBMS mini-project schema.',
      'Database Management Systems',
      JSON.stringify(['Database Management Systems']),
      25, 1, 'OPEN', null, null, null, 0, 0,
      new Date(Date.now() - 18 * 60000).toISOString(),
      new Date(Date.now() - 18 * 60000).toISOString()
    ).lastInsertRowid;
    db.prepare('INSERT INTO sos_scratchpads (ticket_id, content) VALUES (?, ?)').run(
      s2,
      'CREATE TABLE enrollments (\n  student_id INT,\n  course_id VARCHAR(10),\n  FOREIGN KEY (student_id) REFERENCES students(id)\n);'
    );

    // Resolved SOS sessions giving Arjun Shetty 3 Data Structures resolutions (earned badge!)
    for (let i = 1; i <= 3; i++) {
      const sid = insertSos.run(
        i === 1 ? 4 : i === 2 ? 5 : 3,
        1,
        i === 1
          ? 'Dijkstra Priority Queue Complexity Doubt'
          : i === 2
          ? 'Linked List Cycle Detection Proof'
          : 'Binary Search Tree Deletion Edge Cases',
        '15-minute sprint on Data Structures core concepts.',
        'Data Structures',
        JSON.stringify(['Data Structures']),
        20, 0, 'RESOLVED',
        new Date(Date.now() - (i + 2) * 86400000).toISOString(),
        new Date(Date.now() - (i + 2) * 86400000 + 15 * 60000).toISOString(),
        new Date(Date.now() - (i + 2) * 86400000 + 14 * 60000).toISOString(),
        1, 1,
        new Date(Date.now() - (i + 2) * 86400000).toISOString(),
        new Date(Date.now() - (i + 2) * 86400000).toISOString()
      ).lastInsertRowid;
      db.prepare('INSERT INTO sos_scratchpads (ticket_id, content, updated_by) VALUES (?, ?, 1)').run(
        sid,
        'Resolved together during 15-minute sprint.'
      );
    }

    db.prepare(
      `INSERT OR IGNORE INTO subject_badges (user_id, topic, badge_name, resolved_count, earned_at)
       VALUES (1, 'Data Structures', 'Data Structures Helper', 3, datetime('now', '-2 days'))`
    ).run();
  }

  // 6. Seed Availability Slots & Upcoming Appointment
  const availCount = db.prepare('SELECT COUNT(*) AS count FROM availability_slots').get().count;
  if (availCount === 0) {
    const insAvail = db.prepare(
      'INSERT INTO availability_slots (user_id, day_of_week, start_time, end_time, campus_spot) VALUES (?, ?, ?, ?, ?)'
    );
    insAvail.run(1, 'Tue', '16:00', '17:30', 'CSE Block · 2nd Floor Lab');
    insAvail.run(1, 'Thu', '16:00', '17:30', 'CSE Block · 2nd Floor Lab');
    insAvail.run(2, 'Mon', '15:30', '17:00', 'SIT Central Library · Reading Room');
    insAvail.run(2, 'Wed', '15:30', '17:00', 'SIT Central Library · Reading Room');
    insAvail.run(3, 'Wed', '14:00', '16:00', 'ECE & Makerspace Lab');
    insAvail.run(4, 'Tue', '13:30', '15:30', 'Main Academic Block · Atrium');
    insAvail.run(5, 'Thu', '10:30', '12:00', 'Valachil Campus · Courtyard');

    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    db.prepare(
      `INSERT INTO appointments (request_id, organizer_id, participant_id, kind, title, scheduled_date, start_time, end_time, location, status, notes)
       VALUES (2, 1, 2, 'skill', 'UI/UX Design & Wireframing Session', ?, '14:30', '15:10', 'SIT Central Library · Reading Room', 'CONFIRMED', 'Bring laptop with mini-project wireframe draft.')`
    ).run(tomorrow);
  }

  // 7. Seed realistic initial notifications
  const notifCount = db.prepare('SELECT COUNT(*) AS count FROM notifications').get().count;
  if (notifCount === 0) {
    const insNotif = db.prepare(
      `INSERT OR IGNORE INTO notifications (user_id, category, title, body, link, is_read, dedupe_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insNotif.run(
      1, 'exchange', 'Pickup confirmed (#CS-418)',
      '830-Point Solderless Breadboard is checked out. Return due in 2 days at ECE Lab.',
      '/exchanges', 0, 'seed_notif_1', new Date(Date.now() - 35 * 60000).toISOString()
    );
    insNotif.run(
      1, 'sos', 'New SOS doubt in Data Structures',
      'Nikhil Poojary posted: AVL Tree Double Rotation (LR & RL) Trace Help.',
      '/sos', 0, 'seed_notif_2', new Date(Date.now() - 40 * 60000).toISOString()
    );
    insNotif.run(
      1, 'wallet', 'Badge earned: Data Structures Helper',
      'You resolved 3 verified Data Structures SOS sprints at SIT.',
      '/profile', 1, 'seed_notif_3', new Date(Date.now() - 2 * 86400000).toISOString()
    );
  }
}

initSchema();
seedIfEmpty();
if (db.prepare('SELECT COUNT(*) AS count FROM users').get().count > 0) {
  seedExtendedFeatures();
}

