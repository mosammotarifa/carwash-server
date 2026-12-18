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

const validateRegister = [
  body("name").trim().notEmpty().withMessage("Name is required"),
  body("email")
    .trim()
    .notEmpty()
    .withMessage("Email is required")
    .isEmail()
    .withMessage("Please provide a valid email address"),
  body("password")
    .notEmpty()
    .withMessage("Password is required")
    .isLength({ min: 6 })
    .withMessage("Password must be at least 6 characters long"),
  body("phone")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Phone number cannot be empty")
    .isLength({ min: 7, max: 20 })
    .withMessage("Phone number must be between 7 and 20 characters"),
  handleValidationErrors("User registration validation failed"),
];

const validateLogin = [
  body("email")
    .trim()
    .notEmpty()
    .withMessage("Email is required")
    .isEmail()
    .withMessage("Please provide a valid email address"),
  body("password").notEmpty().withMessage("Password is required"),
  handleValidationErrors("Login validation failed"),
];

const validateCreateBranchAccount = [
  body("name").trim().notEmpty().withMessage("Branch account name is required"),
  body("email")
    .trim()
    .notEmpty()
    .withMessage("Email is required")
    .isEmail()
    .withMessage("Please provide a valid email address"),
  body("password")
    .notEmpty()
    .withMessage("Password is required")
    .isLength({ min: 6 })
    .withMessage("Password must be at least 6 characters long"),
  body("phone")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Phone number cannot be empty")
    .isLength({ min: 7, max: 20 })
    .withMessage("Phone number must be between 7 and 20 characters"),
  body("branchId")
    .optional()
    .trim()
    .isMongoId()
    .withMessage("Please provide a valid branch ID"),
  handleValidationErrors("Branch account validation failed"),
];

const validateUpdateProfile = [
  requireNonEmptyBody,
  body("name")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Name cannot be empty"),
  body("phone")
    .optional()
    .trim()
    .notEmpty()
    .withMessage("Phone number cannot be empty")
    .isLength({ min: 7, max: 20 })
    .withMessage("Phone number must be between 7 and 20 characters"),
  handleValidationErrors("Profile update validation failed"),
];

const validateChangePassword = [
  body("currentPassword")
    .notEmpty()
    .withMessage("Current password is required"),
  body("newPassword")
    .notEmpty()
    .withMessage("New password is required")
    .isLength({ min: 6 })
    .withMessage("New password must be at least 6 characters long"),
  handleValidationErrors("Password change validation failed"),
];

const validateAccountStatus = [
  body("isActive")
    .exists({ values: "null" })
    .withMessage("isActive is required")
    .isBoolean({ strict: true })
    .withMessage("isActive must be a boolean"),
  handleValidationErrors("Account status validation failed"),
];

module.exports = {
  validateRegister,
  validateLogin,
  validateCreateBranchAccount,
  validateUpdateProfile,
  validateChangePassword,
  validateAccountStatus,
};
