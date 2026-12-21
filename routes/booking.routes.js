const { verifyToken, verifyRole } = require("../middlewares/auth.middleware");
const express = require("express");
const { ROLES } = require("../utils/constants");
const {
  createBooking,
  getAllBookings,
  getAllBookingById,
  updateBooking,
  updateBookingStatus,
  cancelBooking,
  deletedBooking,
  getBookingStats,
  getServiceBookingStats,
} = require("../controllers/booking.controllers");
const {
  validateBooking,
  validateUpdateBooking,
  validateBookingStatus,
  validateCancelBooking,
} = require("../middlewares/booking.validation");
const { updateBookingPaymentStatus } = require("../controllers/payment.controllers");
const { validateUpdatePaymentStatus } = require("../middlewares/payment.validation");

const bookingRouter = express.Router();

bookingRouter.post(
  "/",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.ADMIN),
  validateBooking,
  createBooking,
);
bookingRouter.get(
  "/",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.BRANCH, ROLES.ADMIN),
  getAllBookings,
);
bookingRouter.get(
  "/my",
  verifyToken,
  verifyRole(ROLES.CUSTOMER),
  getAllBookings,
);
bookingRouter.get(
  "/branch",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  getAllBookings,
);
bookingRouter.get(
  "/stats",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.BRANCH, ROLES.ADMIN),
  getBookingStats,
);
bookingRouter.get(
  "/service-stats",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.BRANCH, ROLES.ADMIN),
  getServiceBookingStats,
);
bookingRouter.get(
  "/:id",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.BRANCH, ROLES.ADMIN),
  getAllBookingById,
);
bookingRouter.patch(
  "/:id",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.BRANCH, ROLES.ADMIN),
  validateUpdateBooking,
  updateBooking,
);
bookingRouter.patch(
  "/:id/status",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  validateBookingStatus,
  updateBookingStatus,
);
bookingRouter.patch(
  "/:id/payment-status",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  validateUpdatePaymentStatus,
  updateBookingPaymentStatus,
);
bookingRouter.put(
  "/:id/payment-status",
  verifyToken,
  verifyRole(ROLES.BRANCH, ROLES.ADMIN),
  validateUpdatePaymentStatus,
  updateBookingPaymentStatus,
);
bookingRouter.patch(
  "/:id/cancel",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.BRANCH, ROLES.ADMIN),
  validateCancelBooking,
  cancelBooking,
);
bookingRouter.delete(
  "/:id",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.ADMIN),
  deletedBooking,
);

module.exports = { bookingRouter };
