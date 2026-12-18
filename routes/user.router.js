const express = require("express");
const {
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
} = require("../controllers/user.controllers");
const { verifyToken, verifyRole } = require("../middlewares/auth.middleware");
const {
  validateRegister,
  validateLogin,
  validateCreateBranchAccount,
  validateUpdateProfile,
  validateChangePassword,
  validateAccountStatus,
} = require("../middlewares/user.validation");
const { ROLES } = require("../utils/constants");

const userRouter = express.Router();

// Public authentication routes
userRouter.post("/register", validateRegister, registerUser);
userRouter.post("/login", validateLogin, loginUser);
userRouter.post("/branch/login", validateLogin, loginBranchUser);

// Authenticated profile & password management
userRouter.get("/profile", verifyToken, getProfile);
userRouter.patch("/profile", verifyToken, validateUpdateProfile, updateProfile);
userRouter.patch(
  "/change-password",
  verifyToken,
  validateChangePassword,
  changePassword,
);

// Admin-only user & branch account management
userRouter.post(
  "/branch",
  verifyToken,
  verifyRole(ROLES.ADMIN),
  validateCreateBranchAccount,
  createBranchAccount,
);
userRouter.get("/", verifyToken, verifyRole(ROLES.ADMIN), getAllUsers);
userRouter.get("/:id", verifyToken, verifyRole(ROLES.ADMIN), getUserById);
userRouter.patch(
  "/:id/status",
  verifyToken,
  verifyRole(ROLES.ADMIN),
  validateAccountStatus,
  updateUserStatus,
);

module.exports = { userRouter };
