
const VALID_ROLES = [
  "admin",
  "vendor",
  "main_affiliate",
  "sub_affiliate",
  "third_party_affiliate",
  "customer",
];

export const PURCHASER_ROLES = Object.freeze([
  "customer",
  "main_affiliate",
  "sub_affiliate",
  "third_party_affiliate",
]);

export const authorizeRoles = (...allowedRoles) => {
  // Validate role names when defining the route
  const invalidRoles = allowedRoles.filter(
    (role) => !VALID_ROLES.includes(role)
  );

  if (invalidRoles.length > 0) {
    throw new Error(`Invalid roles: ${invalidRoles.join(", ")}`);
  }

  return (req, res, next) => {
    // Authentication must run before role authorization
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    // Check whether the user's role is permitted
    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to perform this action.",
      });
    }

    next();
  };
};
