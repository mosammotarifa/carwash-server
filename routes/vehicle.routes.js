const express = require("express");
const {
  addVehicle,
  getVehicles,
  getVehicleById,
  updateVehicle,
  deleteVehicle,
} = require("../controllers/vehicle.controllers");
const { verifyToken, verifyRole } = require("../middlewares/auth.middleware");
const {
  validateCreateVehicle,
  validateUpdateVehicle,
} = require("../middlewares/vehicle.validation");
const { ROLES } = require("../utils/constants");

const vehicleRouter = express.Router();

vehicleRouter.post(
  "/",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.ADMIN),
  validateCreateVehicle,
  addVehicle,
);
vehicleRouter.get(
  "/my",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.ADMIN),
  getVehicles,
);
vehicleRouter.get(
  "/",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.ADMIN),
  getVehicles,
);
vehicleRouter.get(
  "/:id",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.ADMIN),
  getVehicleById,
);
vehicleRouter.patch(
  "/:id",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.ADMIN),
  validateUpdateVehicle,
  updateVehicle,
);
vehicleRouter.delete(
  "/:id",
  verifyToken,
  verifyRole(ROLES.CUSTOMER, ROLES.ADMIN),
  deleteVehicle,
);

module.exports = { vehicleRouter };
