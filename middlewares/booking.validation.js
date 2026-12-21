const { body, validationResult } = require("express-validator");
const { isValidIsoDate, TIME_24H_REGEX } = require("../utils/availability");
const { BOOKING_STATUSES, PAYMENT_STATUSES } = require("../utils/constants");

const handleValidationErrors = (message) => (req, res, next) => {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).send({
      success: false,
      message,
      errors: errors.array(),
    });
  }
  next();
};

const validateBooking = [
  body("branchId")
    .trim()
    .notEmpty()
    .withMessage("Branch ID is required")
    .isMongoId()
    .withMessage("Please provide a valid branch ID"),
  body("serviceId")
    .trim()
    .notEmpty()
    .withMessage("Service ID is required")
    .isMongoId()
    .withMessage("Please provide a valid service ID"),
  body("vehicleId")
    .optional()
    .trim()
    .isMongoId()
    .withMessage("Please provide a valid vehicle ID"),
  body("vehicleInfo")
    .optional()
    .isObject()
    .withMessage("vehicleInfo must be an object"),
  body("vehicleInfo.registrationNumber")
    .if(body("vehicleInfo").exists())
    .trim()
    .notEmpty()
    .withMessage("vehicleInfo.registrationNumber is required"),
  body("customerName")
    .trim()
    .notEmpty()
    .withMessage("Customer name is required"),
  body("phone")
    .trim()
    .notEmpty()
    .withMessage("Phone number is required")
    .matches(/^01[3-9]\d{8}$/)
    .withMessage("Please provide a valid Bangladesh phone number"),
  body("bookingDate")
    .trim()
    .notEmpty()
    .withMessage("Booking date is required")
    .custom((value) => {
      if (!isValidIsoDate(value)) {
        throw new Error("Booking date must use YYYY-MM-DD format");
      }
      return true;
    }),
  body("bookingTime")
    .trim()
    .notEmpty()
    .withMessage("Booking time is required")
    .matches(TIME_24H_REGEX)
    .withMessage("Booking time must use HH:mm 24-hour format"),
  body("address").trim().notEmpty().withMessage("Address is required"),
  body("notes").optional().trim(),
  body("paymentStatus")
    .optional()
    .trim()
    .isIn(Object.values(PAYMENT_STATUSES))
    .withMessage(
      `paymentStatus must be one of: ${Object.values(PAYMENT_STATUSES).join(", ")}`,
    ),
  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).send({
        success: false,
        message: "Booking validation failed",
        errors: errors.array(),
      });
    }
    if (!req.body.vehicleId && !req.body.vehicleInfo) {
      return res.status(400).send({
        success: false,
        message: "Either vehicleId or vehicleInfo is required",
      });
    }
    next();
  },
];

const validateUpdateBooking = [
  body("customerName")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Customer name cannot be empty"),
  body("phone")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Phone number cannot be empty")
    .matches(/^01[3-9]\d{8}$/)
    .withMessage("Please provide a valid Bangladesh phone number"),
  body("bookingDate")
    .optional()
    .trim()
    .custom((value) => {
      if (!isValidIsoDate(value)) {
        throw new Error("Booking date must use YYYY-MM-DD format");
      }
      return true;
    }),
  body("bookingTime")
    .optional()
    .trim()
    .matches(TIME_24H_REGEX)
    .withMessage("Booking time must use HH:mm 24-hour format"),
  body("address")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Address cannot be empty"),
  body("notes").optional().trim(),
  body("paymentStatus")
    .optional()
    .trim()
    .isIn(Object.values(PAYMENT_STATUSES))
    .withMessage(
      `paymentStatus must be one of: ${Object.values(PAYMENT_STATUSES).join(", ")}`,
    ),
  (req, res, next) => {
    if (!req.body || Object.keys(req.body).length === 0) {
      return res.status(400).send({
        success: false,
        message: "Please provide at least one field to update",
      });
    }
    next();
  },
  handleValidationErrors("Booking update validation failed"),
];

const validateBookingStatus = [
  (req, res, next) => {
    const nextBookingStatus = req.body?.bookingStatus ?? req.body?.status;
    const nextPaymentStatus = req.body?.paymentStatus;
    if (!nextBookingStatus && !nextPaymentStatus) {
      return res.status(400).send({
        success: false,
        message: "bookingStatus or paymentStatus is required",
      });
    }
    if (
      nextBookingStatus &&
      ![
        BOOKING_STATUSES.CONFIRMED,
        BOOKING_STATUSES.IN_PROGRESS,
        BOOKING_STATUSES.COMPLETED,
        BOOKING_STATUSES.CANCELLED,
      ].includes(nextBookingStatus)
    ) {
      return res.status(400).send({
        success: false,
        message:
          "bookingStatus must be one of: confirmed, in_progress, completed, cancelled",
      });
    }
    if (
      nextPaymentStatus &&
      !Object.values(PAYMENT_STATUSES).includes(nextPaymentStatus)
    ) {
      return res.status(400).send({
        success: false,
        message: `paymentStatus must be one of: ${Object.values(PAYMENT_STATUSES).join(", ")}`,
      });
    }
    next();
  },
  body("note").optional().trim(),
  handleValidationErrors("Booking status validation failed"),
];

const validateCancelBooking = [
  body("reason").optional().trim(),
  handleValidationErrors("Booking cancellation validation failed"),
];

module.exports = {
  validateBooking,
  validateUpdateBooking,
  validateBookingStatus,
  validateCancelBooking,
};
