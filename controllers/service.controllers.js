const { ObjectId } = require("mongodb");
const { getServiceCollection } = require("../models/service.models");
const { ROLES } = require("../utils/constants");

const getAllServices = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));

    const skip = (page - 1) * limit;
    const ServiceCollection = getServiceCollection(db);

    const search = req.query.search;
    const category = req.query.category;
    const minPrice = Number(req.query.minPrice);
    const maxPrice = Number(req.query.maxPrice);
    const isAdmin = req.user?.role === ROLES.ADMIN;
    const includeInactive = isAdmin && req.query.includeInactive === "true";

    const filter = {
      ...(!includeInactive &&
        (isAdmin && req.query.isActive === "false"
          ? { isActive: false }
          : { isActive: { $ne: false } })),
      ...(category && {
        category: { $regex: `^${category.trim()}$`, $options: "i" },
      }),
      ...(search && {
        name: { $regex: search, $options: "i" },
      }),
      ...(req.query.minPrice || req.query.maxPrice
        ? {
            price: {
              ...(req.query.minPrice && { $gte: minPrice }),
              ...(req.query.maxPrice && { $lte: maxPrice }),
            },
          }
        : {}),
    };

    const totalServices = await ServiceCollection.countDocuments(filter);
    const totalPages = Math.ceil(totalServices / limit);
    const services = await ServiceCollection.find(filter)
      .skip(skip)
      .limit(limit)
      .toArray();

    res.status(200).send({
      success: true,
      message: "Services retrieved successfully",
      currentPage: page,
      totalPages,
      totalServices,
      data: services,
    });
  } catch (error) {
    next(error);
  }
};

const getServiceById = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const ServiceCollection = getServiceCollection(db);
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid service ID",
      });
    }
    const service = await ServiceCollection.findOne({ _id: new ObjectId(id) });
    if (!service || (service.isActive === false && req.user?.role !== ROLES.ADMIN)) {
      return res.status(404).send({
        success: false,
        message: "service not found",
      });
    }
    res.status(200).send({
      success: true,
      message: "service retrieved successfully",
      data: service,
    });
  } catch (error) {
    next(error);
  }
};

const createService = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const ServiceCollection = getServiceCollection(db);
    const now = new Date();
    const serviceData = {
      name: req.body.name.trim(),
      description: req.body.description.trim(),
      price: Number(req.body.price),
      duration: req.body.duration !== undefined ? Number(req.body.duration) : 30,
      category: req.body.category ? req.body.category.trim() : "General",
      image: req.body.image ? req.body.image.trim() : "",
      isActive: req.body.isActive !== undefined ? req.body.isActive : true,
      createdAt: now,
      updatedAt: now,
    };
    const result = await ServiceCollection.insertOne(serviceData);
    res.status(201).send({
      success: true,
      message: "Service created successfully",
      data: { _id: result.insertedId, ...serviceData },
    });
  } catch (error) {
    next(error);
  }
};

const updateService = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const ServiceCollection = getServiceCollection(db);
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid service ID",
      });
    }

    const updateData = {};
    if (req.body.name !== undefined) updateData.name = req.body.name.trim();
    if (req.body.description !== undefined) {
      updateData.description = req.body.description.trim();
    }
    if (req.body.price !== undefined) updateData.price = Number(req.body.price);
    if (req.body.duration !== undefined) {
      updateData.duration = Number(req.body.duration);
    }
    if (req.body.category !== undefined) {
      updateData.category = req.body.category.trim();
    }
    if (req.body.image !== undefined) updateData.image = req.body.image.trim();
    if (req.body.isActive !== undefined) updateData.isActive = req.body.isActive;
    updateData.updatedAt = new Date();

    const service = await ServiceCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: updateData },
      { returnDocument: "after" },
    );
    if (!service) {
      return res.status(404).send({
        success: false,
        message: "Service not found",
      });
    }
    res.status(200).send({
      success: true,
      message: "Service updated successfully",
      data: service,
    });
  } catch (error) {
    next(error);
  }
};

const updateServiceStatus = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const ServiceCollection = getServiceCollection(db);
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid service ID",
      });
    }

    const updated = await ServiceCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: { isActive: req.body.isActive, updatedAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!updated) {
      return res.status(404).send({
        success: false,
        message: "Service not found",
      });
    }

    res.status(200).send({
      success: true,
      message: `Service ${req.body.isActive ? "activated" : "deactivated"} successfully`,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const deleteService = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const serviceCollection = getServiceCollection(db);
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid service ID",
      });
    }
    const result = await serviceCollection.deleteOne({ _id: new ObjectId(id) });
    if (result.deletedCount === 0) {
      return res.status(404).send({
        success: false,
        message: "service not found",
      });
    }
    res.status(200).send({
      success: true,
      message: "Successfully deleted service",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getAllServices,
  getServiceById,
  createService,
  updateService,
  updateServiceStatus,
  deleteService,
};
