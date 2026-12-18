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

const validateService = [
  body("name").trim().notEmpty().withMessage("service name is required"),
  body("description").trim().notEmpty().withMessage("description is required"),
  body("price")
    .isFloat({ min: 0.01 })
    .withMessage("Price must be greater than 0"),
  body("duration")
    .optional()
    .isInt({ min: 1 })
    .withMessage("Duration must be at least 1 minute"),
  body("category")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Category cannot be empty"),
  body("image")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Image path or URL cannot be empty"),
  body("isActive")
    .optional()
    .isBoolean({ strict: true })
    .withMessage("isActive must be a boolean"),
  handleValidationErrors("Validation failed"),
];

const validateUpdateService = [
  body("name")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Services name cannot be empty"),
  body("description")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("service description cannot be empty"),
  body("price")
    .optional()
    .isFloat({ min: 0.01 })
    .withMessage("price must be greater than 0"),
  body("duration")
    .optional()
    .isInt({ min: 1 })
    .withMessage("duration must be at least 1 minute"),
  body("category")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("category cannot be empty"),
  body("image")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("image cannot be empty"),
  body("isActive")
    .optional()
    .isBoolean({ strict: true })
    .withMessage("isActive must be a boolean"),
  (req, res, next) => {
    if (!req.body || Object.keys(req.body).length === 0) {
      return res.status(400).send({
        success: false,
        message: "Please provide at least one field to update",
      });
    }
    next();
  },
  handleValidationErrors("validation failed"),
];

const validateServiceStatus = [
  body("isActive")
    .exists({ values: "null" })
    .withMessage("isActive is required")
    .isBoolean({ strict: true })
    .withMessage("isActive must be a boolean"),
  handleValidationErrors("Service status validation failed"),
];

module.exports = {
  validateService,
  validateUpdateService,
  validateServiceStatus,
};
