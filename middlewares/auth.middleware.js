const jwt = require("jsonwebtoken");
const { ObjectId } = require("mongodb");
const { getUserCollection } = require("../models/user.models");
const { getBranchCollection } = require("../models/branch.models");
const { ROLES, normalizeRole } = require("../utils/constants");

/**
 * Verifies the Bearer JWT, loads the user record to ensure the account still
 * exists and is active, and attaches normalized user metadata to req.user.
 */
const verifyToken = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).send({
        success: false,
        message: "Access denied. No token provided.",
      });
    }

    const token = authHeader.split(" ")[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);

    if (!decoded.userId || !ObjectId.isValid(decoded.userId)) {
      return res.status(401).send({
        success: false,
        message: "Invalid or expired token",
      });
    }

    const db = req.app?.locals?.db;
    if (!db) {
      return res.status(500).send({
        success: false,
        message: "Database connection unavailable",
      });
    }

    const userCollection = getUserCollection(db);
    const user = await userCollection.findOne(
      { _id: new ObjectId(decoded.userId) },
      { projection: { password: 0 } },
    );

    if (!user) {
      return res.status(401).send({
        success: false,
        message: "Invalid or expired token",
      });
    }

    if (user.isActive === false) {
      return res.status(403).send({
        success: false,
        message: "Account is deactivated. Please contact admin.",
      });
    }

    const normalizedRole = normalizeRole(user.role);
    let resolvedBranchId = user.branchId ? user.branchId.toString() : null;

    if (normalizedRole === ROLES.BRANCH && !resolvedBranchId) {
      const ownBranch = await getBranchCollection(db).findOne({
        userId: user._id.toString(),
      });
      if (ownBranch) {
        resolvedBranchId = ownBranch._id.toString();
      }
    }

    req.user = {
      userId: user._id.toString(),
      name: user.name,
      email: user.email,
      role: normalizedRole,
      branchId: resolvedBranchId,
      isActive: user.isActive !== false,
    };

    next();
  } catch (error) {
    return res.status(401).send({
      success: false,
      message: "Invalid or expired token",
    });
  }
};

/**
 * Restricts route access to users matching one of the allowed platform roles.
 */
const verifyRole = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).send({
        success: false,
        message: "Access forbidden. You don't have permission.",
      });
    }

    next();
  };
};

/**
 * Ensures a branch user can only access or modify its own branch, while allowing admins.
 */
const verifyBranchOwnership = async (req, res, next) => {
  try {
    const branchId = req.params.branchId || req.params.id;
    if (!ObjectId.isValid(branchId)) {
      return res.status(400).send({
        success: false,
        message: "Invalid branch ID",
      });
    }

    const db = req.app?.locals?.db;
    const branchCollection = getBranchCollection(db);
    const branch = await branchCollection.findOne({ _id: new ObjectId(branchId) });

    if (!branch) {
      return res.status(404).send({
        success: false,
        message: "Branch not found",
      });
    }

    if (req.user.role === ROLES.ADMIN) {
      req.branch = branch;
      return next();
    }

    const ownsByBranchId = req.user.branchId && req.user.branchId === branchId;
    const ownsByUserId = branch.userId && branch.userId === req.user.userId;

    if (req.user.role !== ROLES.BRANCH || (!ownsByBranchId && !ownsByUserId)) {
      return res.status(403).send({
        success: false,
        message: "Access forbidden. You can only manage your own branch.",
      });
    }

    req.branch = branch;
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Populates req.user if a valid Bearer token is present, without blocking
 * anonymous requests (or requests carrying stale/invalid tokens) on public endpoints.
 */
const optionalAuth = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return next();
    }

    const token = authHeader.split(" ")[1];
    if (!token || token === "null" || token === "undefined") {
      return next();
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (!decoded.userId || !ObjectId.isValid(decoded.userId)) {
      return next();
    }

    const db = req.app?.locals?.db;
    if (!db) {
      return next();
    }

    const user = await getUserCollection(db).findOne(
      { _id: new ObjectId(decoded.userId) },
      { projection: { password: 0 } },
    );
    if (!user || user.isActive === false) {
      return next();
    }

    const normalizedRole = normalizeRole(user.role);
    let resolvedBranchId = user.branchId ? user.branchId.toString() : null;
    if (normalizedRole === ROLES.BRANCH && !resolvedBranchId) {
      const ownBranch = await getBranchCollection(db).findOne({
        userId: user._id.toString(),
      });
      if (ownBranch) {
        resolvedBranchId = ownBranch._id.toString();
      }
    }

    req.user = {
      userId: user._id.toString(),
      name: user.name,
      email: user.email,
      role: normalizedRole,
      branchId: resolvedBranchId,
      isActive: true,
    };

    return next();
  } catch {
    return next();
  }
};

module.exports = { verifyToken, verifyRole, verifyBranchOwnership, optionalAuth };
