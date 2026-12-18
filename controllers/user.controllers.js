const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const { ObjectId } = require("mongodb");
const { getUserCollection } = require("../models/user.models");
const { ROLES, VALID_ROLES, normalizeRole } = require("../utils/constants");

const sanitizeUser = (user) => ({
  userId: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone || null,
  role: normalizeRole(user.role),
  branchId: user.branchId || null,
  isActive: user.isActive !== false,
  createdAt: user.createdAt || null,
  updatedAt: user.updatedAt || null,
});

const createAccount = async (db, { name, email, password, phone, role, branchId }) => {
  const userCollection = getUserCollection(db);
  const normalizedEmail = email.trim().toLowerCase();

  const existingUser = await userCollection.findOne({ email: normalizedEmail });
  if (existingUser) {
    const error = new Error("Email already registered");
    error.status = 409;
    throw error;
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const now = new Date();

  const newUser = {
    name: name.trim(),
    email: normalizedEmail,
    ...(phone && { phone: phone.trim() }),
    password: hashedPassword,
    role,
    ...(branchId && { branchId }),
    isActive: true,
    createdAt: now,
    updatedAt: now,
  };

  const result = await userCollection.insertOne(newUser);
  return {
    userId: result.insertedId,
    name: newUser.name,
    email: newUser.email,
    phone: newUser.phone || null,
    role: newUser.role,
    branchId: newUser.branchId || null,
    isActive: newUser.isActive,
  };
};

const authenticateUser = async (req, res, { requiredRole } = {}) => {
  const db = req.app.locals.db;
  const userCollection = getUserCollection(db);

  const email = req.body.email.trim().toLowerCase();
  const { password } = req.body;

  const existingUser = await userCollection.findOne({ email });
  if (!existingUser) {
    return res.status(401).send({
      success: false,
      message: "Invalid email or password",
    });
  }

  const isPasswordCorrect = await bcrypt.compare(password, existingUser.password);
  if (!isPasswordCorrect) {
    return res.status(401).send({
      success: false,
      message: "Invalid email or password",
    });
  }

  if (existingUser.isActive === false) {
    return res.status(403).send({
      success: false,
      message: "Account is deactivated. Please contact admin.",
    });
  }

  const role = normalizeRole(existingUser.role);
  if (requiredRole && role !== requiredRole) {
    return res.status(403).send({
      success: false,
      message: "Access forbidden for this account role",
    });
  }

  const token = jwt.sign(
    {
      userId: existingUser._id.toString(),
      email: existingUser.email,
      role,
      ...(existingUser.branchId && { branchId: existingUser.branchId.toString() }),
    },
    process.env.JWT_SECRET,
    { expiresIn: "7d" },
  );

  return res.status(200).send({
    success: true,
    message: "Login successful",
    data: {
      userId: existingUser._id,
      name: existingUser.name,
      email: existingUser.email,
      role,
      branchId: existingUser.branchId || null,
      token,
    },
  });
};

const registerUser = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const { name, email, password, phone } = req.body;

    const created = await createAccount(db, {
      name,
      email,
      password,
      phone,
      role: ROLES.CUSTOMER,
    });

    res.status(201).send({
      success: true,
      message: "User registered successfully",
      data: created,
    });
  } catch (error) {
    next(error);
  }
};

const createBranchAccount = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const { name, email, password, phone, branchId } = req.body;

    const created = await createAccount(db, {
      name,
      email,
      password,
      phone,
      branchId,
      role: ROLES.BRANCH,
    });

    res.status(201).send({
      success: true,
      message: "Branch account created successfully",
      data: created,
    });
  } catch (error) {
    next(error);
  }
};

const loginUser = async (req, res, next) => {
  try {
    await authenticateUser(req, res);
  } catch (error) {
    next(error);
  }
};

const loginBranchUser = async (req, res, next) => {
  try {
    await authenticateUser(req, res, { requiredRole: ROLES.BRANCH });
  } catch (error) {
    next(error);
  }
};

const getProfile = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const userCollection = getUserCollection(db);

    const user = await userCollection.findOne(
      { _id: new ObjectId(req.user.userId) },
      { projection: { password: 0 } },
    );

    if (!user) {
      return res.status(404).send({
        success: false,
        message: "User not found",
      });
    }

    res.status(200).send({
      success: true,
      message: "Profile retrieved successfully",
      data: sanitizeUser(user),
    });
  } catch (error) {
    next(error);
  }
};

const updateProfile = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const userCollection = getUserCollection(db);

    const updateFields = {};
    if (req.body.name !== undefined) {
      updateFields.name = req.body.name.trim();
    }
    if (req.body.phone !== undefined) {
      updateFields.phone = req.body.phone.trim();
    }

    if (Object.keys(updateFields).length === 0) {
      return res.status(400).send({
        success: false,
        message: "No updatable profile fields provided",
      });
    }

    updateFields.updatedAt = new Date();

    const updatedUser = await userCollection.findOneAndUpdate(
      { _id: new ObjectId(req.user.userId) },
      { $set: updateFields },
      { returnDocument: "after", projection: { password: 0 } },
    );

    if (!updatedUser) {
      return res.status(404).send({
        success: false,
        message: "User not found",
      });
    }

    res.status(200).send({
      success: true,
      message: "Profile updated successfully",
      data: sanitizeUser(updatedUser),
    });
  } catch (error) {
    next(error);
  }
};

const changePassword = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const userCollection = getUserCollection(db);
    const { currentPassword, newPassword } = req.body;

    const user = await userCollection.findOne({
      _id: new ObjectId(req.user.userId),
    });

    if (!user) {
      return res.status(404).send({
        success: false,
        message: "User not found",
      });
    }

    const isCurrentValid = await bcrypt.compare(currentPassword, user.password);
    if (!isCurrentValid) {
      return res.status(401).send({
        success: false,
        message: "Current password is incorrect",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await userCollection.updateOne(
      { _id: new ObjectId(req.user.userId) },
      { $set: { password: hashedPassword, updatedAt: new Date() } },
    );

    res.status(200).send({
      success: true,
      message: "Password changed successfully",
    });
  } catch (error) {
    next(error);
  }
};

const getAllUsers = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const userCollection = getUserCollection(db);

    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    const { role, isActive, search } = req.query;

    const filter = {
      ...(role && VALID_ROLES.includes(role) && {
        role: role === ROLES.CUSTOMER ? { $in: [ROLES.CUSTOMER, "user"] } : role,
      }),
      ...(isActive === "true" && { isActive: { $ne: false } }),
      ...(isActive === "false" && { isActive: false }),
      ...(search && {
        $or: [
          { name: { $regex: search, $options: "i" } },
          { email: { $regex: search, $options: "i" } },
        ],
      }),
    };

    const totalUsers = await userCollection.countDocuments(filter);
    const totalPages = Math.ceil(totalUsers / limit);
    const users = await userCollection
      .find(filter, { projection: { password: 0 } })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray();

    res.status(200).send({
      success: true,
      message: "Users retrieved successfully",
      currentPage: page,
      totalPages,
      totalUsers,
      data: users.map(sanitizeUser),
    });
  } catch (error) {
    next(error);
  }
};

const getUserById = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const userCollection = getUserCollection(db);
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid user ID",
      });
    }

    const user = await userCollection.findOne(
      { _id: new ObjectId(id) },
      { projection: { password: 0 } },
    );

    if (!user) {
      return res.status(404).send({
        success: false,
        message: "User not found",
      });
    }

    res.status(200).send({
      success: true,
      message: "User retrieved successfully",
      data: sanitizeUser(user),
    });
  } catch (error) {
    next(error);
  }
};

const updateUserStatus = async (req, res, next) => {
  try {
    const db = req.app.locals.db;
    const userCollection = getUserCollection(db);
    const { id } = req.params;
    const { isActive } = req.body;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({
        success: false,
        message: "Invalid user ID",
      });
    }

    if (id === req.user.userId && isActive === false) {
      return res.status(400).send({
        success: false,
        message: "You cannot deactivate your own account",
      });
    }

    const updatedUser = await userCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: { isActive, updatedAt: new Date() } },
      { returnDocument: "after", projection: { password: 0 } },
    );

    if (!updatedUser) {
      return res.status(404).send({
        success: false,
        message: "User not found",
      });
    }

    res.status(200).send({
      success: true,
      message: `Account ${isActive ? "activated" : "deactivated"} successfully`,
      data: sanitizeUser(updatedUser),
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  registerUser,
  createBranchAccount,
  loginUser,
  loginBranchUser,
  getProfile,
  updateProfile,
  changePassword,
  getAllUsers,
  getUserById,
  updateUserStatus,
};
