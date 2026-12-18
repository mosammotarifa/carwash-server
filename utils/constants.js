const ROLES = Object.freeze({
  CUSTOMER: "customer",
  BRANCH: "branch",
  ADMIN: "admin",
});

const VALID_ROLES = Object.freeze(Object.values(ROLES));

const BOOKING_STATUSES = Object.freeze({
  PENDING_PAYMENT: "pending_payment",
  CONFIRMED: "confirmed",
  IN_PROGRESS: "in_progress",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
});

const VALID_BOOKING_STATUSES = Object.freeze(Object.values(BOOKING_STATUSES));

const ACTIVE_BOOKING_STATUSES = Object.freeze([
  BOOKING_STATUSES.PENDING_PAYMENT,
  BOOKING_STATUSES.CONFIRMED,
  BOOKING_STATUSES.IN_PROGRESS,
  "pending",
]);

const PAYMENT_STATUSES = Object.freeze({
  PENDING: "pending",
  PAID: "paid",
  FAILED: "failed",
  REFUNDED: "refunded",
});

const ALLOWED_STATUS_TRANSITIONS = Object.freeze({
  pending: [BOOKING_STATUSES.CONFIRMED, BOOKING_STATUSES.CANCELLED],
  [BOOKING_STATUSES.PENDING_PAYMENT]: [
    BOOKING_STATUSES.CONFIRMED,
    BOOKING_STATUSES.CANCELLED,
  ],
  [BOOKING_STATUSES.CONFIRMED]: [
    BOOKING_STATUSES.IN_PROGRESS,
    BOOKING_STATUSES.COMPLETED,
    BOOKING_STATUSES.CANCELLED,
  ],
  [BOOKING_STATUSES.IN_PROGRESS]: [
    BOOKING_STATUSES.COMPLETED,
    BOOKING_STATUSES.CANCELLED,
  ],
  [BOOKING_STATUSES.COMPLETED]: [],
  [BOOKING_STATUSES.CANCELLED]: [],
});

/**
 * Normalizes legacy role values (e.g., "user") to the canonical platform roles.
 */
const normalizeRole = (role) => {
  if (role === "user") {
    return ROLES.CUSTOMER;
  }
  return role;
};

module.exports = {
  ROLES,
  VALID_ROLES,
  BOOKING_STATUSES,
  VALID_BOOKING_STATUSES,
  ACTIVE_BOOKING_STATUSES,
  PAYMENT_STATUSES,
  ALLOWED_STATUS_TRANSITIONS,
  normalizeRole,
};
