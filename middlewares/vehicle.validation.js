const { body, validationResult } = require("express-validator");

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

const validateCreateVehicle = [
  body("vehicleName").trim().notEmpty().withMessage("Vehicle name is required"),
  body("brand").trim().notEmpty().withMessage("Vehicle brand is required"),
  body("model").trim().notEmpty().withMessage("Vehicle model is required"),
  body("year")
    .optional()
    .isInt({ min: 1900, max: 2100 })
    .withMessage("Year must be a valid 4-digit year"),
  body("color").optional().trim(),
  body("registrationNumber")
    .trim()
    .notEmpty()
    .withMessage("Registration number is required"),
  handleValidationErrors("Vehicle validation failed"),
];

const validateUpdateVehicle = [
  requireNonEmptyBody,
  body("vehicleName")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Vehicle name cannot be empty"),
  body("brand")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Brand cannot be empty"),
  body("model")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Model cannot be empty"),
  body("year")
    .optional()
    .isInt({ min: 1900, max: 2100 })
    .withMessage("Year must be a valid 4-digit year"),
  body("color").optional().trim(),
  body("registrationNumber")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Registration number cannot be empty"),
  handleValidationErrors("Vehicle update validation failed"),
];

module.exports = { validateCreateVehicle, validateUpdateVehicle };
