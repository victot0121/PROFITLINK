export const getAdminDashboard = async (req, res) => {
  res.status(200).json({
    success: true,
    message: "Admin dashboard",
    user: {
      id: req.user._id,
      firstName: req.user.firstName,
      lastName: req.user.lastName,
      email: req.user.email,
      role: req.user.role,
      status: req.user.status,
    },
  });
};
