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

const validateCreateCheckout = [
  body("bookingId")
    .trim()
    .notEmpty()
    .withMessage("bookingId is required")
    .isMongoId()
    .withMessage("Please provide a valid bookingId"),
  body("currency")
    .optional()
    .trim()
    .isLength({ min: 3, max: 3 })
    .withMessage("currency must be a 3-letter ISO code")
    .toLowerCase(),
  body("successUrl")
    .optional()
    .trim()
    .isURL({ require_tld: false })
    .withMessage("successUrl must be a valid URL"),
  body("cancelUrl")
    .optional()
    .trim()
    .isURL({ require_tld: false })
    .withMessage("cancelUrl must be a valid URL"),
  handleValidationErrors("Checkout validation failed"),
];

const validateRefund = [
  body("amount")
    .optional()
    .isFloat({ min: 0.01 })
    .withMessage("Refund amount must be greater than 0"),
  body("reason").optional().trim(),
  handleValidationErrors("Refund validation failed"),
];

module.exports = { validateCreateCheckout, validateRefund };
