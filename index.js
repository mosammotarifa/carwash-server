const path = require("node:path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const cors = require("cors");
const { connectDB } = require("./config/db");
const { ensureDatabaseIndexes } = require("./config/indexes");
const { seedCategories } = require("./utils/seedCategories");
const { seedServices } = require("./utils/seedServices");

const { serviceRouter } = require("./routes/service.routers");
const { errorHandler } = require("./middlewares/error.middleware");
const { notFoundHandler } = require("./middlewares/not-found.middleware");
const { bookingRouter } = require("./routes/booking.routes");
const { userRouter } = require("./routes/user.router");
const { branchRouter } = require("./routes/branch.routes");
const { vehicleRouter } = require("./routes/vehicle.routes");
const { paymentRouter } = require("./routes/payment.routes");
const { reviewRouter } = require("./routes/review.routes");
const { dashboardRouter } = require("./routes/dashboard.routes");
const { notificationRouter } = require("./routes/notification.routes");
const { categoryRouter } = require("./routes/category.routes");
const { handleStripeWebhook } = require("./controllers/payment.controllers");

const createApp = (db = null, options = {}) => {
  const app = express();
  if (db) {
    app.locals.db = db;
  }
  if (options.stripe) {
    app.locals.stripe = options.stripe;
  }
  if (options.mailer) {
    app.locals.mailer = options.mailer;
  }

  // middleware
  app.use(cors());

  // Stripe webhook requires the raw Buffer body before express.json()
  app.post(
    "/api/v1/payments/webhook",
    express.raw({ type: "application/json" }),
    handleStripeWebhook,
  );
  app.post(
    "/payments/webhook",
    express.raw({ type: "application/json" }),
    handleStripeWebhook,
  );

  app.use(express.json());

  // v1 API routes
  app.use("/api/v1/services", serviceRouter);
  app.use("/api/v1/bookings", bookingRouter);
  app.use("/api/v1/users", userRouter);
  app.use("/api/v1/branches", branchRouter);
  app.use("/api/v1/vehicles", vehicleRouter);
  app.use("/api/v1/payments", paymentRouter);
  app.use("/api/v1/reviews", reviewRouter);
  app.use("/api/v1/dashboard", dashboardRouter);
  app.use("/api/v1/notifications", notificationRouter);
  app.use("/api/v1/categories", categoryRouter);

  // backward-compatible route mounts
  app.use("/service", serviceRouter);
  app.use("/services", serviceRouter);
  app.use("/booking", bookingRouter);
  app.use("/bookings", bookingRouter);
  app.use("/users", userRouter);
  app.use("/branches", branchRouter);
  app.use("/branch", branchRouter);
  app.use("/vehicles", vehicleRouter);
  app.use("/payments", paymentRouter);
  app.use("/reviews", reviewRouter);
  app.use("/dashboard", dashboardRouter);
  app.use("/notifications", notificationRouter);
  app.use("/categories", categoryRouter);

  // home
  app.get("/", async (req, res) => {
    res.send({
      success: true,
      message: "Server successfully running",
    });
  });

  // 404 & centralized error handler (always after routers)
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};

const port = process.env.PORT || 5000;

const startServer = async () => {
  try {
    const db = await connectDB();
    try {
      await ensureDatabaseIndexes(db);
    } catch (indexError) {
      console.error("Warning: failed to ensure some database indexes:", indexError.message);
    }
    try {
      await seedCategories(db);
      await seedServices(db);
    } catch (seedError) {
      console.error("Warning: startup seeding error:", seedError.message);
    }
    const app = createApp(db);
    app.listen(port, () => {
      console.log("server successfull connected");
    });
  } catch (error) {
    console.error("Failed to setup Server", error);
    process.exit(1);
  }
};

if (require.main === module) {
  startServer();
}

module.exports = { createApp, startServer };
