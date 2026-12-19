// Clerk issues a JWT from its "convex" JWT template; Convex verifies it against this issuer.
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
};
