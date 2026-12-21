const { ObjectId } = require("mongodb");
const { getBranchCollection } = require("../models/branch.models");
const { getBranchServiceCollection } = require("../models/branchService.models");
const { getAvailabilityCollection } = require("../models/availability.models");
const { getServiceCollection } = require("../models/service.models");
const { getCategoryCollection } = require("../models/category.models");
const { getBookingCollection } = require("../models/booking.models");
const { getUserCollection } = require("../models/user.models");
const { ROLES, normalizeRole } = require("../utils/constants");
const { isValidIsoDate, computeDateSlots } = require("../utils/availability");

const slugify = (text) =>
  String(text)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const isAdminOrBranchOwner = (req, branch) => {
  if (!req.user) return false;
  if (req.user.role === ROLES.ADMIN) return true;
  if (req.user.role !== ROLES.BRANCH) return false;
  const branchId = branch._id.toString();
  return req.user.branchId === branchId || branch.userId === req.user.userId;
};

const verifyBranchUserLink = async (db, userId) => {
  const userCollection = getUserCollection(db);
  const user = await userCollection.findOne({ _id: new ObjectId(userId) });
  if (!user) {
    const error = new Error("Assigned branch user not found");
    error.status = 404;
    throw error;
  }
  if (normalizeRole(user.role) !== ROLES.BRANCH) {
    const error = new Error("Assigned user must have the branch role");
    error.status = 400;
    throw error;
  }
  return user;
};

const createBranch = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchCollection = getBranchCollection(db);
    const userCollection = getUserCollection(db);

    const {
      name,
      slug,
      description,
      logo,
      coverImage,
      phone,
      email,
      address,
      city,
      area,
      postalCode,
      location,
      openingHours,
      ownerName,
      userId,
    } = req.body;

    const normalizedSlug = slug ? slug.trim().toLowerCase() : slugify(name);
    const existingSlug = await branchCollection.findOne({ slug: normalizedSlug });
    if (existingSlug) {
      return res.status(409).send({
        success: false,
        message: "A branch with this slug already exists",
      });
    }

    if (req.user.role === ROLES.BRANCH) {
      if (userId && userId.trim() !== req.user.userId) {
        return res.status(403).send({
          success: false,
          message: "Branch accounts can only create a branch for themselves",
        });
      }

      const existingOwnBranch = await branchCollection.findOne({
        $or: [
          ...(req.user.branchId && ObjectId.isValid(req.user.branchId)
            ? [{ _id: new ObjectId(req.user.branchId) }]
            : []),
          { userId: req.user.userId },
        ],
      });
      if (existingOwnBranch) {
        return res.status(409).send({
          success: false,
          message: "You already have a branch profile",
        });
      }
    }

    const targetUserId =
      req.user.role === ROLES.BRANCH
        ? req.user.userId
        : userId
          ? userId.trim()
          : null;

    if (targetUserId && req.user.role === ROLES.ADMIN) {
      await verifyBranchUserLink(db, targetUserId);
    }

    const [lng, lat] = location.coordinates.map(Number);
    const now = new Date();

    const branchDoc = {
      name: name.trim(),
      slug: normalizedSlug,
      description: description ? description.trim() : "",
      logo: logo ? logo.trim() : "",
      coverImage: coverImage ? coverImage.trim() : "",
      phone: phone.trim(),
      email: email.trim().toLowerCase(),
      address: address.trim(),
      city: city.trim(),
      area: area.trim(),
      postalCode: postalCode ? postalCode.trim() : "",
      location: {
        type: "Point",
        coordinates: [lng, lat],
      },
      openingHours: Array.isArray(openingHours) ? openingHours : [],
      ownerName: ownerName
        ? ownerName.trim()
        : req.user.role === ROLES.BRANCH
          ? req.user.name || ""
          : "",
      ...(targetUserId && { userId: targetUserId }),
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    const result = await branchCollection.insertOne(branchDoc);
    const createdBranchId = result.insertedId.toString();

    if (targetUserId) {
      await userCollection.updateOne(
        { _id: new ObjectId(targetUserId) },
        { $set: { branchId: createdBranchId, updatedAt: now } },
      );
    }

    res.status(201).send({
      success: true,
      message: "Branch created successfully",
      data: {
        _id: result.insertedId,
        ...branchDoc,
      },
    });
  } catch (error) {
    next(error);
  }
};

const findBranchForUser = async (db, user) => {
  const branchCollection = getBranchCollection(db);
  const query =
    user.branchId && ObjectId.isValid(user.branchId)
      ? {
          $or: [
            { _id: new ObjectId(user.branchId) },
            { userId: user.userId },
          ],
        }
      : { userId: user.userId };
  return branchCollection.findOne(query);
};

const getMyBranch = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branch = await findBranchForUser(db, req.user);
    if (!branch) {
      return res.status(404).send({
        success: false,
        message: "Branch profile not found",
      });
    }

    res.status(200).send({
      success: true,
      message: "Branch profile retrieved successfully",
      data: branch,
    });
  } catch (error) {
    next(error);
  }
};

const getAllBranches = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchCollection = getBranchCollection(db);

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const { search, city, area, isActive, includeInactive } = req.query;
    const isAdmin = req.user?.role === ROLES.ADMIN;

    const filter = {
      ...(isAdmin && includeInactive === "true"
        ? {}
        : isAdmin && isActive === "false"
          ? { isActive: false }
          : { isActive: true }),
      ...(city && { city: { $regex: `^${city.trim()}$`, $options: "i" } }),
      ...(area && { area: { $regex: `^${area.trim()}$`, $options: "i" } }),
      ...(search && {
        $or: [
          { name: { $regex: search, $options: "i" } },
          { address: { $regex: search, $options: "i" } },
          { city: { $regex: search, $options: "i" } },
          { area: { $regex: search, $options: "i" } },
        ],
      }),
    };

    const totalBranches = await branchCollection.countDocuments(filter);
    const totalPages = Math.ceil(totalBranches / limit);
    const branches = await branchCollection
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray();

    res.status(200).send({
      success: true,
      message: "Branches retrieved successfully",
      currentPage: page,
      totalPages,
      totalBranches,
      data: branches,
    });
  } catch (error) {
    next(error);
  }
};

const getNearbyBranches = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchCollection = getBranchCollection(db);

    const lng = Number(req.query.lng ?? req.query.longitude);
    const lat = Number(req.query.lat ?? req.query.latitude);
    const maxDistance = Number(req.query.maxDistance) || 10000;
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 10));

    const branches = await branchCollection
      .aggregate([
        {
          $geoNear: {
            near: { type: "Point", coordinates: [lng, lat] },
            distanceField: "distanceMeters",
            maxDistance,
            query: { isActive: true },
            spherical: true,
          },
        },
        { $limit: limit },
      ])
      .toArray();

    res.status(200).send({
      success: true,
      message: "Nearby branches retrieved successfully",
      count: branches.length,
      data: branches,
    });
  } catch (error) {
    next(error);
  }
};

const getBranchById = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchCollection = getBranchCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid branch ID",
      });
    }

    const branch = await branchCollection.findOne({ _id: new ObjectId(id) });
    if (!branch) {
      return res.status(404).send({
        success: false,
        message: "Branch not found",
      });
    }

    if (branch.isActive === false && !isAdminOrBranchOwner(req, branch)) {
      return res.status(404).send({
        success: false,
        message: "Branch not found",
      });
    }

    res.status(200).send({
      success: true,
      message: "Branch retrieved successfully",
      data: branch,
    });
  } catch (error) {
    next(error);
  }
};

const updateBranch = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchCollection = getBranchCollection(db);
    const userCollection = getUserCollection(db);
    const branch = req.branch;
    const branchId = branch._id.toString();

    const allowedFields = [
      "name",
      "description",
      "logo",
      "coverImage",
      "phone",
      "email",
      "address",
      "city",
      "area",
      "postalCode",
      "openingHours",
      "ownerName",
    ];

    const updateFields = {};
    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        updateFields[field] =
          typeof req.body[field] === "string"
            ? req.body[field].trim()
            : req.body[field];
      }
    }

    if (updateFields.email) {
      updateFields.email = updateFields.email.toLowerCase();
    }

    if (req.body.location?.coordinates) {
      const [lng, lat] = req.body.location.coordinates.map(Number);
      updateFields.location = { type: "Point", coordinates: [lng, lat] };
    }

    if (req.user.role === ROLES.ADMIN) {
      if (req.body.slug !== undefined) {
        const normalizedSlug = req.body.slug.trim().toLowerCase();
        const existingSlug = await branchCollection.findOne({
          slug: normalizedSlug,
          _id: { $ne: branch._id },
        });
        if (existingSlug) {
          return res.status(409).send({
            success: false,
            message: "A branch with this slug already exists",
          });
        }
        updateFields.slug = normalizedSlug;
      }

      if (req.body.userId !== undefined) {
        await verifyBranchUserLink(db, req.body.userId);
        updateFields.userId = req.body.userId.trim();
      }
    }

    if (Object.keys(updateFields).length === 0) {
      return res.status(400).send({
        success: false,
        message: "No permitted fields provided to update",
      });
    }

    updateFields.updatedAt = new Date();

    const updated = await branchCollection.findOneAndUpdate(
      { _id: branch._id },
      { $set: updateFields },
      { returnDocument: "after" },
    );

    if (updateFields.userId) {
      await userCollection.updateOne(
        { _id: new ObjectId(updateFields.userId) },
        { $set: { branchId, updatedAt: updateFields.updatedAt } },
      );
    }

    res.status(200).send({
      success: true,
      message: "Branch updated successfully",
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const updateMyBranch = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branch = await findBranchForUser(db, req.user);
    if (!branch) {
      return res.status(404).send({
        success: false,
        message: "Branch profile not found",
      });
    }

    req.branch = branch;
    return updateBranch(req, res, next);
  } catch (error) {
    next(error);
  }
};

const updateBranchStatus = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchCollection = getBranchCollection(db);
    const { id } = req.params;
    const { isActive } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid branch ID",
      });
    }

    const updated = await branchCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: { isActive, updatedAt: new Date() } },
      { returnDocument: "after" },
    );

    if (!updated) {
      return res.status(404).send({
        success: false,
        message: "Branch not found",
      });
    }

    res.status(200).send({
      success: true,
      message: `Branch ${isActive ? "activated" : "deactivated"} successfully`,
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

const deleteBranch = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchCollection = getBranchCollection(db);
    const branchServiceCollection = getBranchServiceCollection(db);
    const availabilityCollection = getAvailabilityCollection(db);
    const userCollection = getUserCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid branch ID",
      });
    }

    const result = await branchCollection.deleteOne({ _id: new ObjectId(id) });
    if (result.deletedCount === 0) {
      return res.status(404).send({
        success: false,
        message: "Branch not found",
      });
    }

    await Promise.all([
      branchServiceCollection.deleteMany({ branchId: id }),
      availabilityCollection.deleteOne({ branchId: id }),
      userCollection.updateMany(
        { branchId: id },
        { $set: { branchId: null, updatedAt: new Date() } },
      ),
    ]);

    res.status(200).send({
      success: true,
      message: "Branch deleted successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const getBranchServices = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchCollection = getBranchCollection(db);
    const branchServiceCollection = getBranchServiceCollection(db);
    const serviceCollection = getServiceCollection(db);
    const { branchId } = req.params;

    if (!ObjectId.isValid(branchId)) {
      return res.status(400).send({
        success: false,
        message: "Invalid branch ID",
      });
    }

    const branch = await branchCollection.findOne({ _id: new ObjectId(branchId) });
    if (!branch || (branch.isActive === false && !isAdminOrBranchOwner(req, branch))) {
      return res.status(404).send({
        success: false,
        message: "Branch not found",
      });
    }

    const includeUnavailable =
      req.query.includeUnavailable === "true" && isAdminOrBranchOwner(req, branch);

    const branchServices = await branchServiceCollection
      .find({
        branchId,
        ...(!includeUnavailable && { isAvailable: true }),
      })
      .toArray();

    const serviceIds = branchServices
      .map((bs) => bs.serviceId)
      .filter((sid) => ObjectId.isValid(sid))
      .map((sid) => new ObjectId(sid));

    const globalServices = serviceIds.length
      ? await serviceCollection.find({ _id: { $in: serviceIds } }).toArray()
      : [];

    const serviceMap = new Map(
      globalServices.map((s) => [s._id.toString(), s]),
    );

    const data = branchServices
      .map((bs) => {
        const globalService = serviceMap.get(bs.serviceId);
        if (!globalService) return null;
        if (!includeUnavailable && globalService.isActive === false) return null;

        const resolvedName = bs.name ?? globalService.name;
        return {
          _id: bs._id,
          branchId: bs.branchId,
          serviceId: bs.serviceId,
          name: resolvedName,
          slug: bs.slug || globalService.slug || slugify(resolvedName),
          description: bs.description ?? globalService.description,
          category: bs.category ?? globalService.category ?? null,
          categoryId: bs.categoryId ?? globalService.categoryId ?? null,
          image: bs.image ?? globalService.image ?? null,
          price: bs.price ?? globalService.price ?? null,
          basePrice: globalService.price ?? null,
          duration: bs.duration ?? globalService.duration ?? null,
          isAvailable: bs.isAvailable,
          updatedAt: bs.updatedAt,
        };
      })
      .filter(Boolean);

    res.status(200).send({
      success: true,
      message: "Branch services retrieved successfully",
      data,
    });
  } catch (error) {
    next(error);
  }
};

const resolveCategory = async (db, { category, categoryId }) => {
  if (categoryId) {
    const categoryCollection = getCategoryCollection(db);
    const catDoc = await categoryCollection.findOne({
      _id: new ObjectId(categoryId),
    });
    if (!catDoc) {
      const err = new Error("Category not found");
      err.status = 404;
      throw err;
    }
    return { category: catDoc.name, categoryId };
  }
  return {
    category: category ? category.trim() : "General",
    categoryId: null,
  };
};

const upsertBranchService = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchServiceCollection = getBranchServiceCollection(db);
    const serviceCollection = getServiceCollection(db);
    const { branchId } = req.params;
    const {
      serviceId,
      name,
      slug,
      description,
      category,
      categoryId,
      image,
      price,
      duration,
      isAvailable,
    } = req.body;

    const now = new Date();

    // Free-named service creation directly on the branch when serviceId is omitted
    if (!serviceId) {
      const resolvedCat = await resolveCategory(db, { category, categoryId });
      const availableFlag = isAvailable !== undefined ? isAvailable : true;
      const normalizedSlug = slug ? slug.trim().toLowerCase() : slugify(name);

      const newServiceDoc = {
        name: name.trim(),
        slug: normalizedSlug,
        description: description ? description.trim() : "",
        price: Number(price),
        duration: duration !== undefined ? Number(duration) : 30,
        category: resolvedCat.category,
        ...(resolvedCat.categoryId && { categoryId: resolvedCat.categoryId }),
        image: image ? image.trim() : "",
        isActive: availableFlag,
        branchId,
        userId: req.user.userId,
        createdAt: now,
        updatedAt: now,
      };

      const serviceInsert = await serviceCollection.insertOne(newServiceDoc);
      const newServiceId = serviceInsert.insertedId.toString();

      const branchServiceDoc = {
        branchId,
        serviceId: newServiceId,
        price: newServiceDoc.price,
        duration: newServiceDoc.duration,
        isAvailable: availableFlag,
        createdAt: now,
        updatedAt: now,
      };
      const bsInsert = await branchServiceCollection.insertOne(branchServiceDoc);

      return res.status(201).send({
        success: true,
        message: "Branch service created successfully",
        data: {
          _id: bsInsert.insertedId,
          branchId,
          serviceId: newServiceId,
          name: newServiceDoc.name,
          slug: newServiceDoc.slug,
          description: newServiceDoc.description,
          category: newServiceDoc.category,
          categoryId: newServiceDoc.categoryId || null,
          image: newServiceDoc.image,
          price: branchServiceDoc.price,
          basePrice: newServiceDoc.price,
          duration: branchServiceDoc.duration,
          isAvailable: branchServiceDoc.isAvailable,
          createdAt: now,
          updatedAt: now,
        },
      });
    }

    const globalService = await serviceCollection.findOne({
      _id: new ObjectId(serviceId),
    });
    if (!globalService) {
      return res.status(404).send({
        success: false,
        message: "Global service not found",
      });
    }

    const existing = await branchServiceCollection.findOne({ branchId, serviceId });
    const resolvedPrice =
      price !== undefined
        ? Number(price)
        : (existing?.price ?? globalService.price);

    if (!Number.isFinite(resolvedPrice) || resolvedPrice <= 0) {
      return res.status(400).send({
        success: false,
        message: "price is required for this branch service",
      });
    }

    const updateDoc = {
      branchId,
      serviceId,
      price: resolvedPrice,
      ...(duration !== undefined
        ? { duration: Number(duration) }
        : globalService.duration !== undefined
          ? { duration: globalService.duration }
          : {}),
      isAvailable: isAvailable !== undefined ? isAvailable : true,
      updatedAt: now,
    };

    if (existing) {
      const updated = await branchServiceCollection.findOneAndUpdate(
        { _id: existing._id },
        { $set: updateDoc },
        { returnDocument: "after" },
      );
      return res.status(200).send({
        success: true,
        message: "Branch service updated successfully",
        data: updated,
      });
    }

    const insertDoc = { ...updateDoc, createdAt: now };
    const result = await branchServiceCollection.insertOne(insertDoc);

    res.status(201).send({
      success: true,
      message: "Branch service added successfully",
      data: { _id: result.insertedId, ...insertDoc },
    });
  } catch (error) {
    next(error);
  }
};

const findBranchServiceRecord = async (branchServiceCollection, branchId, serviceIdOrRecordId) => {
  return branchServiceCollection.findOne({
    branchId,
    $or: [
      { serviceId: serviceIdOrRecordId },
      { _id: new ObjectId(serviceIdOrRecordId) },
    ],
  });
};

const updateBranchService = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchServiceCollection = getBranchServiceCollection(db);
    const serviceCollection = getServiceCollection(db);
    const { branchId, serviceId } = req.params;

    if (!ObjectId.isValid(serviceId)) {
      return res.status(400).send({
        success: false,
        message: "Invalid service ID",
      });
    }

    const existing = await findBranchServiceRecord(
      branchServiceCollection,
      branchId,
      serviceId,
    );

    if (!existing) {
      return res.status(404).send({
        success: false,
        message: "Branch service not found",
      });
    }

    const resolvedAvailable =
      req.body.isAvailable !== undefined
        ? req.body.isAvailable === true || req.body.isAvailable === "true"
        : req.body.isActive !== undefined
          ? req.body.isActive === true || req.body.isActive === "true"
          : undefined;

    const now = new Date();
    const serviceSync = {
      ...(typeof req.body.name === "string" &&
        req.body.name.trim() !== "" && { name: req.body.name.trim() }),
      ...(typeof req.body.slug === "string" &&
        req.body.slug.trim() !== "" && {
          slug: req.body.slug.trim().toLowerCase(),
        }),
      ...(typeof req.body.description === "string" && {
        description: req.body.description.trim(),
      }),
      ...(typeof req.body.image === "string" && { image: req.body.image.trim() }),
      ...(req.body.price !== undefined &&
        req.body.price !== "" &&
        req.body.price !== null && { price: Number(req.body.price) }),
      ...(req.body.duration !== undefined &&
        req.body.duration !== "" &&
        req.body.duration !== null && {
          duration: Number(req.body.duration),
        }),
      ...(resolvedAvailable !== undefined && {
        isActive: resolvedAvailable,
      }),
    };

    if (req.body.category || req.body.categoryId) {
      const resolvedCat = await resolveCategory(db, {
        category: req.body.category,
        categoryId: req.body.categoryId,
      });
      serviceSync.category = resolvedCat.category;
      if (resolvedCat.categoryId) {
        serviceSync.categoryId = resolvedCat.categoryId;
      }
    }

    const updateFields = {
      ...(serviceSync.name !== undefined && { name: serviceSync.name }),
      ...(serviceSync.slug !== undefined && { slug: serviceSync.slug }),
      ...(serviceSync.description !== undefined && {
        description: serviceSync.description,
      }),
      ...(serviceSync.image !== undefined && { image: serviceSync.image }),
      ...(serviceSync.category !== undefined && {
        category: serviceSync.category,
      }),
      ...(serviceSync.categoryId !== undefined && {
        categoryId: serviceSync.categoryId,
      }),
      ...(serviceSync.price !== undefined && { price: serviceSync.price }),
      ...(serviceSync.duration !== undefined && {
        duration: serviceSync.duration,
      }),
      ...(resolvedAvailable !== undefined && {
        isAvailable: resolvedAvailable,
      }),
      updatedAt: now,
    };

    const updated = await branchServiceCollection.findOneAndUpdate(
      { _id: existing._id },
      { $set: updateFields },
      { returnDocument: "after" },
    );

    let mergedData = updated;
    if (ObjectId.isValid(existing.serviceId)) {
      const globalService = await serviceCollection.findOne({
        _id: new ObjectId(existing.serviceId),
      });
      if (globalService) {
        if (Object.keys(serviceSync).length > 0) {
          serviceSync.updatedAt = now;
          await serviceCollection.updateOne(
            { _id: globalService._id, branchId },
            { $set: serviceSync },
          );
        }
        const resolvedName = updated.name ?? serviceSync.name ?? globalService.name;
        mergedData = {
          _id: updated._id,
          branchId: updated.branchId,
          serviceId: updated.serviceId,
          name: resolvedName,
          slug: updated.slug || serviceSync.slug || globalService.slug || slugify(resolvedName),
          description: updated.description ?? serviceSync.description ?? globalService.description,
          category: updated.category ?? serviceSync.category ?? globalService.category ?? null,
          categoryId: updated.categoryId ?? serviceSync.categoryId ?? globalService.categoryId ?? null,
          image: updated.image ?? serviceSync.image ?? globalService.image ?? null,
          price: updated.price ?? globalService.price ?? null,
          basePrice: globalService.price ?? null,
          duration: updated.duration ?? globalService.duration ?? null,
          isAvailable: updated.isAvailable,
          updatedAt: updated.updatedAt,
        };
      }
    }

    res.status(200).send({
      success: true,
      message: "Branch service updated successfully",
      data: mergedData,
    });
  } catch (error) {
    next(error);
  }
};

const removeBranchService = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchServiceCollection = getBranchServiceCollection(db);
    const serviceCollection = getServiceCollection(db);
    const { branchId, serviceId } = req.params;

    if (!ObjectId.isValid(serviceId)) {
      return res.status(400).send({
        success: false,
        message: "Invalid service ID",
      });
    }

    const existing = await findBranchServiceRecord(
      branchServiceCollection,
      branchId,
      serviceId,
    );

    if (!existing) {
      return res.status(404).send({
        success: false,
        message: "Branch service not found",
      });
    }

    const result = await branchServiceCollection.deleteOne({ _id: existing._id });

    if (ObjectId.isValid(existing.serviceId)) {
      await serviceCollection.deleteOne({
        _id: new ObjectId(existing.serviceId),
        branchId,
      });
    }

    res.status(200).send({
      success: true,
      message: "Branch service removed successfully",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

const setBranchAvailability = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const availabilityCollection = getAvailabilityCollection(db);
    const branchCollection = getBranchCollection(db);
    const { branchId } = req.params;

    const weeklySchedule = [...req.body.weeklySchedule]
      .map((entry) => ({
        day: entry.day,
        isOpen: entry.isOpen,
        openTime: entry.isOpen ? entry.openTime : null,
        closeTime: entry.isOpen ? entry.closeTime : null,
        slotDurationMinutes: entry.slotDurationMinutes || 30,
        maxConcurrentBookings: entry.maxConcurrentBookings || 1,
      }))
      .sort((a, b) => a.day - b.day);

    const holidays = Array.isArray(req.body.holidays)
      ? [...new Set(req.body.holidays)].sort()
      : [];

    const now = new Date();
    const existing = await availabilityCollection.findOne({ branchId });

    let savedAvailability;
    if (existing) {
      savedAvailability = await availabilityCollection.findOneAndUpdate(
        { branchId },
        { $set: { weeklySchedule, holidays, updatedAt: now } },
        { returnDocument: "after" },
      );
    } else {
      const doc = { branchId, weeklySchedule, holidays, createdAt: now, updatedAt: now };
      const result = await availabilityCollection.insertOne(doc);
      savedAvailability = { _id: result.insertedId, ...doc };
    }

    await branchCollection.updateOne(
      { _id: new ObjectId(branchId) },
      { $set: { openingHours: weeklySchedule, updatedAt: now } },
    );

    res.status(200).send({
      success: true,
      message: "Branch availability updated successfully",
      data: savedAvailability,
    });
  } catch (error) {
    next(error);
  }
};

const getBranchAvailability = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchCollection = getBranchCollection(db);
    const availabilityCollection = getAvailabilityCollection(db);
    const bookingCollection = getBookingCollection(db);
    const { branchId } = req.params;
    const { date } = req.query;

    if (!ObjectId.isValid(branchId)) {
      return res.status(400).send({
        success: false,
        message: "Invalid branch ID",
      });
    }

    const branch = await branchCollection.findOne({ _id: new ObjectId(branchId) });
    if (!branch || (branch.isActive === false && !isAdminOrBranchOwner(req, branch))) {
      return res.status(404).send({
        success: false,
        message: "Branch not found",
      });
    }

    const availability = await availabilityCollection.findOne({ branchId });
    if (!availability) {
      return res.status(404).send({
        success: false,
        message: "Branch availability schedule has not been configured",
      });
    }

    if (!date) {
      return res.status(200).send({
        success: true,
        message: "Branch availability retrieved successfully",
        data: availability,
      });
    }

    if (!isValidIsoDate(date)) {
      return res.status(400).send({
        success: false,
        message: "date query parameter must use YYYY-MM-DD format",
      });
    }

    const result = await computeDateSlots({
      availability,
      bookingCollection,
      branchId,
      date,
    });

    const sanitizedSlots = result.slots.map(({ bookings, ...slot }) => slot);

    res.status(200).send({
      success: true,
      message: "Branch availability retrieved successfully",
      data: {
        ...result,
        slots: sanitizedSlots,
      },
    });
  } catch (error) {
    next(error);
  }
};

const getBranchAvailableDates = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const branchCollection = getBranchCollection(db);
    const availabilityCollection = getAvailabilityCollection(db);
    const bookingCollection = getBookingCollection(db);
    const { branchId } = req.params;

    if (!ObjectId.isValid(branchId)) {
      return res.status(400).send({
        success: false,
        message: "Invalid branch ID",
      });
    }

    const branch = await branchCollection.findOne({ _id: new ObjectId(branchId) });
    if (!branch || (branch.isActive === false && !isAdminOrBranchOwner(req, branch))) {
      return res.status(404).send({
        success: false,
        message: "Branch not found",
      });
    }

    const availability = await availabilityCollection.findOne({ branchId });
    if (!availability) {
      return res.status(404).send({
        success: false,
        message: "Branch availability schedule has not been configured",
      });
    }

    const startDateStr =
      req.query.startDate || new Date().toISOString().slice(0, 10);
    if (!isValidIsoDate(startDateStr)) {
      return res.status(400).send({
        success: false,
        message: "startDate must use YYYY-MM-DD format",
      });
    }

    const days = Math.min(30, Math.max(1, Number(req.query.days) || 14));
    const start = new Date(`${startDateStr}T00:00:00.000Z`);
    const availableDates = [];

    for (let i = 0; i < days; i += 1) {
      const current = new Date(start);
      current.setUTCDate(start.getUTCDate() + i);
      const dateStr = current.toISOString().slice(0, 10);

      const dayResult = await computeDateSlots({
        availability,
        bookingCollection,
        branchId,
        date: dateStr,
      });

      const availableSlotsCount = dayResult.slots.filter((s) => s.available).length;
      if (dayResult.isOpen && availableSlotsCount > 0) {
        availableDates.push({
          date: dateStr,
          availableSlotsCount,
          openTime: dayResult.openTime,
          closeTime: dayResult.closeTime,
        });
      }
    }

    res.status(200).send({
      success: true,
      message: "Available booking dates retrieved successfully",
      data: availableDates,
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createBranch,
  getMyBranch,
  getAllBranches,
  getNearbyBranches,
  getBranchById,
  updateBranch,
  updateMyBranch,
  updateBranchStatus,
  deleteBranch,
  getBranchServices,
  upsertBranchService,
  updateBranchService,
  removeBranchService,
  setBranchAvailability,
  getBranchAvailability,
  getBranchAvailableDates,
};
