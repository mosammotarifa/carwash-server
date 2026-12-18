const { ObjectId } = require("mongodb");
const { getVehicleCollection } = require("../models/vehicle.models");
const { ROLES } = require("../utils/constants");

const buildVehicleScopeFilter = (user, baseFilter = {}) => {
  if (user.role === ROLES.ADMIN) {
    return { ...baseFilter };
  }
  return { ...baseFilter, userId: user.userId };
};

const addVehicle = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const vehicleCollection = getVehicleCollection(db);
    const { vehicleName, brand, model, year, color, registrationNumber } = req.body;

    const now = new Date();
    const doc = {
      userId: req.user.userId,
      vehicleName: vehicleName.trim(),
      brand: brand.trim(),
      model: model.trim(),
      ...(year !== undefined && { year: Number(year) }),
      ...(color !== undefined && { color: color.trim() }),
      registrationNumber: registrationNumber.trim().toUpperCase(),
      createdAt: now,
      updatedAt: now,
    };

    const result = await vehicleCollection.insertOne(doc);
    res.status(201).send({
      success: true,
      message: "Vehicle added successfully",
      data: { _id: result.insertedId, ...doc },
    });
  } catch (error) {
    next(error);
  }
};

const getVehicles = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const vehicleCollection = getVehicleCollection(db);
    const filter = buildVehicleScopeFilter(req.user);

    const vehicles = await vehicleCollection
      .find(filter)
      .sort({ createdAt: -1 })
      .toArray();

    res.status(200).send({
      success: true,
      message: "Vehicles retrieved successfully",
      data: vehicles,
    });
  } catch (error) {
    next(error);
  }
};

const getVehicleById = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const vehicleCollection = getVehicleCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid vehicle ID",
      });
    }

    const filter = buildVehicleScopeFilter(req.user, { _id: new ObjectId(id) });
    const vehicle = await vehicleCollection.findOne(filter);

    if (!vehicle) {
      return res.status(404).send({
        success: false,
        message: "Vehicle not found",
      });
    }

    res.status(200).send({
      success: true,
      message: "Vehicle retrieved successfully",
      data: vehicle,
    });
  } catch (error) {
    next(error);
  }
};

const updateVehicle = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const vehicleCollection = getVehicleCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid vehicle ID",
      });
    }

    const allowed = ["vehicleName", "brand", "model", "color", "registrationNumber"];
    const updateFields = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        updateFields[key] =
          key === "registrationNumber"
            ? req.body[key].trim().toUpperCase()
            : req.body[key].trim();
      }
    }
    if (req.body.year !== undefined) {
      updateFields.year = Number(req.body.year);
    }

    if (Object.keys(updateFields).length === 0) {
      return res.status(400).send({
        success: false,
        message: "No updatable vehicle fields provided",
      });
    }

    updateFields.updatedAt = new Date();

    const filter = buildVehicleScopeFilter(req.user, { _id: new ObjectId(id) });
    const updated = await vehicleCollection.findOneAndUpdate(
      filter,
      { $set: updateFields },
      { returnDocument: "after" },
    );

    if (!updated) {
      return res.status(404).send({
        success: false,
        message: "Vehicle not found",
      });
    }

    res.status(200).send({
      success: true,
      message: "Vehicle updated successfully",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const deleteVehicle = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const vehicleCollection = getVehicleCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid vehicle ID",
      });
    }

    const filter = buildVehicleScopeFilter(req.user, { _id: new ObjectId(id) });
    const result = await vehicleCollection.deleteOne(filter);

    if (result.deletedCount === 0) {
      return res.status(404).send({
        success: false,
        message: "Vehicle not found",
      });
    }

    res.status(200).send({
      success: true,
      message: "Vehicle deleted successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  addVehicle,
  getVehicles,
  getVehicleById,
  updateVehicle,
  deleteVehicle,
};
