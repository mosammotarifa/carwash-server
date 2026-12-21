const { body, query, validationResult } = require("express-validator");

const TIME_24H_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_ISO_REGEX = /^\d{4}-\d{2}-\d{2}$/;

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

const requireNonEmptyBody = (req, res, next) => {
  if (!req.body || Object.keys(req.body).length === 0) {
    return res.status(400).send({
      success: false,
      message: "Please provide at least one field to update",
    });
  }
  next();
};

const validateCoordinates = (value) => {
  if (!Array.isArray(value) || value.length !== 2) {
    throw new Error("location.coordinates must be [longitude, latitude]");
  }
  const [lng, lat] = value.map(Number);
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error("Longitude must be between -180 and 180");
  }
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    throw new Error("Latitude must be between -90 and 90");
  }
  return true;
};

const validateCreateBranch = [
  body("name").trim().notEmpty().withMessage("Branch name is required"),
  body("slug")
    .optional()
    .trim()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .withMessage("Slug must contain lowercase letters, numbers, and hyphens"),
  body("description").optional().trim(),
  body("logo").optional().trim(),
  body("coverImage").optional().trim(),
  body("phone").trim().notEmpty().withMessage("Branch phone is required"),
  body("email")
    .trim()
    .notEmpty()
    .withMessage("Branch email is required")
    .isEmail()
    .withMessage("Please provide a valid branch email"),
  body("address").trim().notEmpty().withMessage("Address is required"),
  body("city").trim().notEmpty().withMessage("City is required"),
  body("area").trim().notEmpty().withMessage("Area is required"),
  body("postalCode").optional().trim(),
  body("location.coordinates")
    .exists()
    .withMessage("location.coordinates [longitude, latitude] is required")
    .custom(validateCoordinates),
  body("openingHours")
    .optional()
    .isArray()
    .withMessage("openingHours must be an array"),
  body("ownerName").optional().trim(),
  body("userId")
    .optional()
    .trim()
    .isMongoId()
    .withMessage("Please provide a valid userId"),
  handleValidationErrors("Branch validation failed"),
];

const validateUpdateBranch = [
  requireNonEmptyBody,
  body("name")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Branch name cannot be empty"),
  body("slug")
    .optional()
    .trim()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .withMessage("Slug must contain lowercase letters, numbers, and hyphens"),
  body("description").optional().trim(),
  body("logo").optional().trim(),
  body("coverImage").optional().trim(),
  body("phone")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Phone cannot be empty"),
  body("email")
    .optional()
    .trim()
    .isEmail()
    .withMessage("Please provide a valid branch email"),
  body("address")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Address cannot be empty"),
  body("city").optional().trim().notEmpty().withMessage("City cannot be empty"),
  body("area").optional().trim().notEmpty().withMessage("Area cannot be empty"),
  body("postalCode").optional().trim(),
  body("location.coordinates").optional().custom(validateCoordinates),
  body("openingHours")
    .optional()
    .isArray()
    .withMessage("openingHours must be an array"),
  body("ownerName").optional().trim(),
  body("userId")
    .optional()
    .trim()
    .isMongoId()
    .withMessage("Please provide a valid userId"),
  handleValidationErrors("Branch update validation failed"),
];

const validateBranchStatus = [
  body("isActive")
    .exists({ values: "null" })
    .withMessage("isActive is required")
    .isBoolean({ strict: true })
    .withMessage("isActive must be a boolean"),
  handleValidationErrors("Branch status validation failed"),
];

const validateNearbyQuery = [
  query("lng")
    .optional()
    .isFloat({ min: -180, max: 180 })
    .withMessage("lng must be between -180 and 180"),
  query("longitude")
    .optional()
    .isFloat({ min: -180, max: 180 })
    .withMessage("longitude must be between -180 and 180"),
  query("lat")
    .optional()
    .isFloat({ min: -90, max: 90 })
    .withMessage("lat must be between -90 and 90"),
  query("latitude")
    .optional()
    .isFloat({ min: -90, max: 90 })
    .withMessage("latitude must be between -90 and 90"),
  query("maxDistance")
    .optional()
    .isFloat({ min: 1 })
    .withMessage("maxDistance must be greater than 0"),
  query("limit")
    .optional()
    .isInt({ min: 1, max: 50 })
    .withMessage("limit must be between 1 and 50"),
  (req, res, next) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).send({
        success: false,
        message: "Nearby query validation failed",
        errors: errors.array(),
      });
    }
    const lng = req.query.lng ?? req.query.longitude;
    const lat = req.query.lat ?? req.query.latitude;
    if (lng === undefined || lat === undefined) {
      return res.status(400).send({
        success: false,
        message: "lng/longitude and lat/latitude query parameters are required",
      });
    }
    next();
  },
];

const validateUpsertBranchService = [
  body("serviceId")
    .optional({ values: "falsy" })
    .trim()
    .isMongoId()
    .withMessage("Please provide a valid serviceId"),
  body("name")
    .if((value, { req }) => !req.body.serviceId)
    .trim()
    .notEmpty()
    .withMessage("Service name is required when serviceId is not provided"),
  body("slug")
    .optional({ values: "falsy" })
    .trim()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .withMessage("Slug must contain lowercase letters, numbers, and hyphens"),
  body("description").optional({ values: "falsy" }).trim(),
  body("category").optional({ values: "falsy" }).trim(),
  body("categoryId")
    .optional({ values: "falsy" })
    .trim()
    .isMongoId()
    .withMessage("Please provide a valid categoryId"),
  body("image").optional({ values: "falsy" }).trim(),
  body("price")
    .if((value, { req }) => !req.body.serviceId)
    .exists({ values: "null" })
    .withMessage("price is required when creating a new branch service")
    .isFloat({ min: 0.01 })
    .withMessage("price must be greater than 0"),
  body("price")
    .optional({ values: "falsy" })
    .isFloat({ min: 0.01 })
    .withMessage("price must be greater than 0"),
  body("duration")
    .optional({ values: "falsy" })
    .isInt({ min: 1 })
    .withMessage("duration must be at least 1 minute"),
  body("isAvailable")
    .optional()
    .isBoolean()
    .withMessage("isAvailable must be a boolean"),
  handleValidationErrors("Branch service validation failed"),
];

const validateUpdateBranchService = [
  requireNonEmptyBody,
  body("name")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Service name cannot be empty"),
  body("slug")
    .optional({ values: "falsy" })
    .trim()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .withMessage("Slug must contain lowercase letters, numbers, and hyphens"),
  body("description").optional({ values: "falsy" }).trim(),
  body("category").optional({ values: "falsy" }).trim(),
  body("categoryId")
    .optional({ values: "falsy" })
    .trim()
    .isMongoId()
    .withMessage("Please provide a valid categoryId"),
  body("image").optional({ values: "falsy" }).trim(),
  body("price")
    .optional({ values: "falsy" })
    .isFloat({ min: 0.01 })
    .withMessage("price must be greater than 0"),
  body("duration")
    .optional({ values: "falsy" })
    .isInt({ min: 1 })
    .withMessage("duration must be at least 1 minute"),
  body("isAvailable")
    .optional()
    .isBoolean()
    .withMessage("isAvailable must be a boolean"),
  body("isActive")
    .optional()
    .isBoolean()
    .withMessage("isActive must be a boolean"),
  handleValidationErrors("Branch service update validation failed"),
];

const validateAvailability = [
  body("weeklySchedule")
    .isArray({ min: 1, max: 7 })
    .withMessage("weeklySchedule must be an array with 1 to 7 day entries")
    .custom((schedule) => {
      const seenDays = new Set();
      for (const entry of schedule) {
        if (!Number.isInteger(entry.day) || entry.day < 0 || entry.day > 6) {
          throw new Error("Each schedule day must be an integer from 0 (Sun) to 6 (Sat)");
        }
        if (seenDays.has(entry.day)) {
          throw new Error(`Duplicate schedule entry for day ${entry.day}`);
        }
        seenDays.add(entry.day);

        if (typeof entry.isOpen !== "boolean") {
          throw new Error("Each schedule entry must include boolean isOpen");
        }
        if (entry.isOpen) {
          if (!TIME_24H_REGEX.test(entry.openTime || "") || !TIME_24H_REGEX.test(entry.closeTime || "")) {
            throw new Error("openTime and closeTime must use HH:mm 24-hour format when isOpen is true");
          }
          if (entry.openTime >= entry.closeTime) {
            throw new Error("openTime must be earlier than closeTime");
          }
        }
        if (
          entry.slotDurationMinutes !== undefined &&
          (!Number.isInteger(entry.slotDurationMinutes) || entry.slotDurationMinutes < 5)
        ) {
          throw new Error("slotDurationMinutes must be an integer >= 5");
        }
        if (
          entry.maxConcurrentBookings !== undefined &&
          (!Number.isInteger(entry.maxConcurrentBookings) || entry.maxConcurrentBookings < 1)
        ) {
          throw new Error("maxConcurrentBookings must be an integer >= 1");
        }
      }
      return true;
    }),
  body("holidays")
    .optional()
    .isArray()
    .withMessage("holidays must be an array of YYYY-MM-DD strings")
    .custom((holidays) => {
      for (const d of holidays) {
        if (typeof d !== "string" || !DATE_ISO_REGEX.test(d)) {
          throw new Error("Each holiday must be a YYYY-MM-DD date string");
        }
      }
      return true;
    }),
  handleValidationErrors("Branch availability validation failed"),
];

module.exports = {
  validateCreateBranch,
  validateUpdateBranch,
  validateBranchStatus,
  validateNearbyQuery,
  validateUpsertBranchService,
  validateUpdateBranchService,
  validateAvailability,
};
