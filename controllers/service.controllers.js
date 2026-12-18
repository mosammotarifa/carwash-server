const { ObjectId } = require("mongodb");
const { getServiceCollection } = require("../models/service.models");
const { getBranchServiceCollection } = require("../models/branchService.models");
const { getBranchCollection } = require("../models/branch.models");
const { getCategoryCollection } = require("../models/category.models");
const { ROLES } = require("../utils/constants");

const slugify = (text) =>
  String(text)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const isServiceOwner = (user, service) => {
  if (!user || user.role !== ROLES.BRANCH) return false;
  if (service.userId && service.userId === user.userId) return true;
  if (user.branchId && service.branchId && service.branchId === user.branchId) {
    return true;
  }
  return false;
};

const getAllServices = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));

    const skip = (page - 1) * limit;
    const ServiceCollection = getServiceCollection(db);

    const search = req.query.search;
    const category = req.query.category;
    const branchId = req.query.branchId;
    const globalOnly = req.query.globalOnly === "true";
    const minPrice = Number(req.query.minPrice);
    const maxPrice = Number(req.query.maxPrice);
    const isAdmin = req.user?.role === ROLES.ADMIN;
    const isBranch = req.user?.role === ROLES.BRANCH;
    const includeInactive =
      (isAdmin || isBranch) && req.query.includeInactive === "true";

    const filter = {
      ...(!includeInactive &&
        (isAdmin && req.query.isActive === "false"
          ? { isActive: false }
          : { isActive: { $ne: false } })),
      ...(globalOnly && {
        $or: [
          { isGlobal: true },
          { branchId: null },
          { branchId: { $exists: false } },
        ],
      }),
      ...(branchId && { branchId }),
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

    const allowedSortFields = ["name", "price", "duration", "category", "createdAt"];
    const sortQuery = req.query.sort;
    let sortBy = allowedSortFields.includes(req.query.sortBy)
      ? req.query.sortBy
      : "createdAt";
    let sortOrder =
      sortQuery === "asc" || sortQuery === "oldest" || sortQuery === "1"
        ? 1
        : -1;

    if (sortQuery === "price_asc") {
      sortBy = "price";
      sortOrder = 1;
    } else if (sortQuery === "price_desc") {
      sortBy = "price";
      sortOrder = -1;
    } else if (sortQuery === "name_asc") {
      sortBy = "name";
      sortOrder = 1;
    } else if (sortQuery === "name_desc") {
      sortBy = "name";
      sortOrder = -1;
    } else if (!req.query.sortBy && !sortQuery) {
      sortBy = "name";
      sortOrder = 1;
    }

    const sortOptions =
      sortBy === "createdAt"
        ? { createdAt: sortOrder }
        : { [sortBy]: sortOrder, createdAt: -1 };

    const totalServices = await ServiceCollection.countDocuments(filter);
    const totalPages = Math.ceil(totalServices / limit);
    const services = await ServiceCollection.find(filter)
      .sort(sortOptions)
      .skip(skip)
      .limit(limit)
      .toArray();

    // Enrich services with branch pricing summary (minPrice, maxPrice, branchCount)
    const serviceIds = services.map((s) => s._id.toString());
    const BranchServiceCollection = getBranchServiceCollection(db);
    const activeBranchServices = serviceIds.length
      ? await BranchServiceCollection.find({
          serviceId: { $in: serviceIds },
          isAvailable: true,
        }).toArray()
      : [];

    const priceSummaryMap = new Map();
    for (const bs of activeBranchServices) {
      if (typeof bs.price !== "number" || !Number.isFinite(bs.price)) continue;
      const current = priceSummaryMap.get(bs.serviceId) || {
        minPrice: bs.price,
        maxPrice: bs.price,
        branchCount: 0,
      };
      current.minPrice = Math.min(current.minPrice, bs.price);
      current.maxPrice = Math.max(current.maxPrice, bs.price);
      current.branchCount += 1;
      priceSummaryMap.set(bs.serviceId, current);
    }

    const enrichedServices = services.map((s) => {
      const summary = priceSummaryMap.get(s._id.toString());
      return {
        ...s,
        slug: s.slug || slugify(s.name),
        minPrice: summary ? summary.minPrice : (s.price ?? null),
        maxPrice: summary ? summary.maxPrice : (s.price ?? null),
        branchCount: summary ? summary.branchCount : 0,
      };
    });

    res.status(200).send({
      success: true,
      message: "Services retrieved successfully",
      currentPage: page,
      totalPages,
      totalServices,
      data: enrichedServices,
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
    const canViewInactive =
      req.user?.role === ROLES.ADMIN || isServiceOwner(req.user, service || {});

    if (!service || (service.isActive === false && !canViewInactive)) {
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
    const BranchServiceCollection = getBranchServiceCollection(db);
    const BranchCollection = getBranchCollection(db);
    const now = new Date();

    let branchId = req.user.branchId || null;
    if (!branchId) {
      const ownBranch = await BranchCollection.findOne({
        userId: req.user.userId,
      });
      branchId = ownBranch ? ownBranch._id.toString() : null;
    }

    if (!branchId) {
      return res.status(400).send({
        success: false,
        message: "Please create your branch profile before creating services",
      });
    }

    let resolvedCategory = req.body.category
      ? req.body.category.trim()
      : "General";
    let resolvedCategoryId = null;
    if (req.body.categoryId) {
      const categoryDoc = await getCategoryCollection(db).findOne({
        _id: new ObjectId(req.body.categoryId),
      });
      if (!categoryDoc) {
        return res.status(404).send({
          success: false,
          message: "Category not found",
        });
      }
      resolvedCategory = categoryDoc.name;
      resolvedCategoryId = req.body.categoryId.trim();
    }

    const normalizedSlug = req.body.slug
      ? req.body.slug.trim().toLowerCase()
      : slugify(req.body.name);

    const serviceData = {
      name: req.body.name.trim(),
      slug: normalizedSlug,
      description: req.body.description ? req.body.description.trim() : "",
      ...(req.body.price !== undefined && { price: Number(req.body.price) }),
      duration: req.body.duration !== undefined ? Number(req.body.duration) : 30,
      category: resolvedCategory,
      ...(resolvedCategoryId && { categoryId: resolvedCategoryId }),
      image: req.body.image ? req.body.image.trim() : "",
      isActive: req.body.isActive !== undefined ? req.body.isActive : true,
      userId: req.user.userId,
      branchId,
      createdAt: now,
      updatedAt: now,
    };

    const result = await ServiceCollection.insertOne(serviceData);
    const createdId = result.insertedId.toString();

    if (branchId && serviceData.price !== undefined) {
      await BranchServiceCollection.insertOne({
        branchId,
        serviceId: createdId,
        price: serviceData.price,
        duration: serviceData.duration,
        isAvailable: serviceData.isActive,
        createdAt: now,
        updatedAt: now,
      });
    }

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
    const BranchServiceCollection = getBranchServiceCollection(db);
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid service ID",
      });
    }

    const existing = await ServiceCollection.findOne({ _id: new ObjectId(id) });
    if (!existing) {
      return res.status(404).send({
        success: false,
        message: "Service not found",
      });
    }

    if (!isServiceOwner(req.user, existing)) {
      return res.status(403).send({
        success: false,
        message: "Access forbidden. You can only manage your own services.",
      });
    }

    const updateData = {};
    if (req.body.name !== undefined) updateData.name = req.body.name.trim();
    if (req.body.slug !== undefined) {
      updateData.slug = req.body.slug.trim().toLowerCase();
    }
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
    if (req.body.categoryId !== undefined) {
      const categoryDoc = await getCategoryCollection(db).findOne({
        _id: new ObjectId(req.body.categoryId),
      });
      if (!categoryDoc) {
        return res.status(404).send({
          success: false,
          message: "Category not found",
        });
      }
      updateData.category = categoryDoc.name;
      updateData.categoryId = req.body.categoryId.trim();
    }
    if (req.body.image !== undefined) updateData.image = req.body.image.trim();
    if (req.body.isActive !== undefined) updateData.isActive = req.body.isActive;
    updateData.updatedAt = new Date();

    const service = await ServiceCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: updateData },
      { returnDocument: "after" },
    );

    if (existing.branchId) {
      const branchSync = {
        ...(updateData.price !== undefined && { price: updateData.price }),
        ...(updateData.duration !== undefined && {
          duration: updateData.duration,
        }),
        ...(updateData.isActive !== undefined && {
          isAvailable: updateData.isActive,
        }),
        updatedAt: updateData.updatedAt,
      };
      await BranchServiceCollection.updateOne(
        { branchId: existing.branchId, serviceId: id },
        { $set: branchSync },
      );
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
    const BranchServiceCollection = getBranchServiceCollection(db);
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid service ID",
      });
    }

    const existing = await ServiceCollection.findOne({ _id: new ObjectId(id) });
    if (!existing) {
      return res.status(404).send({
        success: false,
        message: "Service not found",
      });
    }

    if (!isServiceOwner(req.user, existing)) {
      return res.status(403).send({
        success: false,
        message: "Access forbidden. You can only manage your own services.",
      });
    }

    const now = new Date();
    const updated = await ServiceCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: { isActive: req.body.isActive, updatedAt: now } },
      { returnDocument: "after" },
    );

    if (existing.branchId) {
      await BranchServiceCollection.updateOne(
        { branchId: existing.branchId, serviceId: id },
        { $set: { isAvailable: req.body.isActive, updatedAt: now } },
      );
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
    const branchServiceCollection = getBranchServiceCollection(db);
    const id = req.params.id;
    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid service ID",
      });
    }

    const existing = await serviceCollection.findOne({ _id: new ObjectId(id) });
    if (!existing) {
      return res.status(404).send({
        success: false,
        message: "service not found",
      });
    }

    if (!isServiceOwner(req.user, existing)) {
      return res.status(403).send({
        success: false,
        message: "Access forbidden. You can only manage your own services.",
      });
    }

    const result = await serviceCollection.deleteOne({ _id: new ObjectId(id) });
    await branchServiceCollection.deleteMany({ serviceId: id });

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
