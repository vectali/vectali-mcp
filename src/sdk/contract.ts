// Generated from OpenAPI. DO NOT EDIT.
export const routes = {
  "health": "/health",
  "convertImage": "/api/v1/vectorize",
  "getAllowance": "/api/v1/billing",
  "getVector": "/api/v1/files/{conversion_id}/{format}"
} as const;
export const limits = {"bytes":10485760,"pixels":4000000,"side":4096} as const;
export const formats = ["svg","pdf","eps","dxf"] as const;
export const idempotencyPattern = "^[A-Za-z0-9._:-]{8,128}$";
