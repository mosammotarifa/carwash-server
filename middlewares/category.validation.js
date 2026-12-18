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

const validateCreateCategory = [
  body("name").trim().notEmpty().withMessage("Category name is required"),
  body("slug")
    .optional()
    .trim()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .withMessage("Slug must contain lowercase letters, numbers, and hyphens"),
  body("description").optional().trim(),
  body("image").optional().trim(),
  body("isActive")
    .optional()
    .isBoolean({ strict: true })
    .withMessage("isActive must be a boolean"),
  handleValidationErrors("Category validation failed"),
];

const validateUpdateCategory = [
  body("name")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Category name cannot be empty"),
  body("slug")
    .optional()
    .trim()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .withMessage("Slug must contain lowercase letters, numbers, and hyphens"),
  body("description").optional().trim(),
  body("image").optional().trim(),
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
  handleValidationErrors("Category update validation failed"),
];

module.exports = { validateCreateCategory, validateUpdateCategory };
