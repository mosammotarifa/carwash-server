const Stripe = require("stripe");

let cachedStripeClient = null;

/**
 * Returns the injected Stripe client (e.g. for testing) or initializes the
 * Stripe SDK client from STRIPE_SECRET_KEY.
 */
const getStripeClient = (req) => {
  if (req?.app?.locals?.stripe) {
    return req.app.locals.stripe;
  }

  const secretKey = (process.env.STRIPE_SECRET_KEY || "").trim();
  if (!secretKey) {
    const error = new Error("STRIPE_SECRET_KEY is missing from environment variables");
    error.status = 500;
    throw error;
  }

  if (!cachedStripeClient) {
    cachedStripeClient = new Stripe(secretKey);
  }
  return cachedStripeClient;
};

module.exports = { getStripeClient };
