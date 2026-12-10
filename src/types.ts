export type ListingType = 'resource' | 'skill';
export type ListingStatus = 'available' | 'borrowed' | 'paused';
export type RequestStatus = 'pending' | 'confirmed' | 'completed' | 'declined' | 'cancelled';
export type GearState =
  | 'AVAILABLE'
  | 'REQUESTED'
  | 'ESCROWED'
  | 'CHECKED_OUT'
  | 'OVERDUE'
  | 'RETURNED'
  | 'DISPUTED'
  | 'DECLINED'
  | 'CANCELLED';

export interface User {
  id: number;
  name: string;
  email: string;
  initials: string;
  major: string;
  grad_year: string;
  bio: string;
  campus_zone: string;
  verified_edu: number | boolean;
  email_alerts?: number | boolean;
  show_major?: number | boolean;
  role?: 'student' | 'admin';
  status?: 'active' | 'suspended';
  wanted_skills?: string;
  subject_interests?: string;
}

export interface SubjectBadge {
  topic: string;
  badge_name: string;
  resolved_count: number;
  earned: boolean;
  earned_at: string | null;
  threshold: number;
}

export interface ReliabilitySummary {
  onTimeReturns: number;
  overdueReturns: number;
  totalEligible: number;
  scorePercent: number;
}

export interface Listing {
  id: number;
  owner_id: number;
  owner_name: string;
  owner_initials: string;
  owner_major: string;
  owner_grad_year: string;
  owner_verified: boolean;
  owner_bio?: string;
  owner_campus_zone?: string;
  owner_completed_count?: number;
  owner_badges?: { badge_name: string; topic: string; resolved_count: number }[];
  type: ListingType;
  title: string;
  category: string;
  description: string;
  status: ListingStatus;
  pickup_zone: string;
  zone_code: string;
  condition: string | null;
  loan_days: number | null;
  image_url: string | null;
  care_notes: string | null;
  credit_cost?: number;
  min_reliability?: number;
  session_minutes: number | null;
  format: string | null;
  level: string | null;
  topics: string[];
  availability_note: string | null;
  created_at: string;
  is_bookmarked: boolean;
}

export interface Review {
  id: number;
  request_id: number;
  listing_id: number;
  reviewer_id: number;
  reviewee_id: number;
  reviewer_name: string;
  reviewer_initials: string;
  reviewer_major: string;
  note: string;
  helpful_tag: string;
  created_at: string;
}

export interface ExchangeRequest {
  id: number;
  listing_id: number;
  requester_id: number;
  owner_id: number;
  status: RequestStatus;
  gear_state: GearState;
  due_at: string | null;
  checked_out_at: string | null;
  returned_at: string | null;
  escrow_amount: number;
  extension_approved: number;
  proposed_window: string;
  handoff_spot: string;
  handoff_code: string;
  note: string;
  created_at: string;
  updated_at: string;
  listing_title: string;
  listing_type: ListingType;
  listing_category: string;
  listing_zone_code: string;
  listing_image_url: string | null;
  listing_session_minutes: number | null;
  listing_loan_days: number | null;
  listing_credit_cost?: number;
  listing_min_reliability?: number;
  requester_name: string;
  requester_initials: string;
  requester_major: string;
  owner_name: string;
  owner_initials: string;
  owner_major: string;
  role: 'owner' | 'requester';
  last_message: {
    id: number;
    body: string;
    sender_name: string;
    created_at: string;
  } | null;
  message_count: number;
  has_reviewed?: boolean;
  condition_count?: number;
}

export interface ConditionRecord {
  id: number;
  request_id: number;
  stage: 'pickup' | 'return';
  condition_grade: 'Excellent' | 'Good' | 'Fair' | 'Damaged';
  scratches_notes: string;
  missing_components: string;
  component_count: number;
  accessories: string;
  notes: string;
  photo_note: string;
  submitted_by: number;
  submitter_name?: string;
  created_at: string;
}

export interface HandoverToken {
  id: number;
  request_id: number;
  action_type: 'pickup' | 'return';
  token: string;
  pin_code: string;
  created_by: number;
  target_user_id: number;
  expires_at: string;
  attempts: number;
  max_attempts: number;
  used_at: string | null;
  created_at: string;
}

export interface ThreadMessage {
  id: number;
  request_id: number;
  sender_id: number;
  sender_name: string;
  sender_initials: string;
  body: string;
  created_at: string;
}

export interface SosTicket {
  id: number;
  requester_id: number;
  tutor_id: number | null;
  requester_name: string;
  requester_initials: string;
  requester_major: string;
  tutor_name: string | null;
  tutor_initials: string | null;
  tutor_major: string | null;
  title: string;
  description: string;
  subject: string;
  topics: string[];
  duration_minutes: number;
  credit_reward: number;
  is_priority: number;
  status: 'OPEN' | 'CLAIMED' | 'IN_PROGRESS' | 'RESOLVED' | 'EXPIRED' | 'CANCELLED';
  sprint_started_at: string | null;
  sprint_ends_at: string | null;
  resolved_at: string | null;
  requester_confirmed: number;
  tutor_completed: number;
  feedback_note: string;
  created_at: string;
  updated_at: string;
}

export interface CreditAccount {
  user_id: number;
  available_balance: number;
  held_balance: number;
  total_earned: number;
  total_spent: number;
  updated_at: string;
}

export interface LedgerTransaction {
  id: number;
  tx_type: 'EARN' | 'SPEND' | 'ESCROW_HOLD' | 'ESCROW_RELEASE' | 'REFUND' | 'PENALTY' | 'ADJUSTMENT';
  direction: 'CREDIT' | 'DEBIT' | 'HOLD' | 'RELEASE';
  amount: number;
  balance_after: number;
  related_type: string | null;
  related_id: number | null;
  description: string;
  status: string;
  created_at: string;
}

export interface NotificationItem {
  id: number;
  category: string;
  title: string;
  body: string;
  link: string;
  is_read: number;
  created_at: string;
}

export interface AvailabilitySlot {
  id: number;
  user_id: number;
  day_of_week: string;
  start_time: string;
  end_time: string;
  campus_spot: string;
  is_active: number;
}

export interface Appointment {
  id: number;
  request_id: number | null;
  organizer_id: number;
  participant_id: number;
  organizer_name: string;
  participant_name: string;
  kind: 'pickup' | 'return' | 'skill' | 'sos';
  title: string;
  scheduled_date: string;
  start_time: string;
  end_time: string;
  location: string;
  status: 'PENDING' | 'CONFIRMED' | 'RESCHEDULE_REQUESTED' | 'CANCELLED' | 'COMPLETED';
  notes: string;
}

export interface Dispute {
  id: number;
  reference_type: 'exchange' | 'sos';
  reference_id: number;
  reporter_id: number;
  against_user_id: number;
  reporter_name: string;
  against_name: string;
  moderator_name?: string | null;
  category: string;
  description: string;
  status: 'OPEN' | 'UNDER_REVIEW' | 'AWAITING_INFORMATION' | 'RESOLVED' | 'REJECTED' | 'CLOSED';
  resolution_notes: string;
  escrow_decision: string;
  created_at: string;
  updated_at: string;
  evidence?: { id: number; submitter_name: string; note: string; evidence_url: string; created_at: string }[];
  conditions?: ConditionRecord[];
}

export interface CampusStats {
  activeResources: number;
  activeSkills: number;
  completedExchanges: number;
  zonesCount: number;
}
