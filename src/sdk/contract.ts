// Generated from OpenAPI. DO NOT EDIT.
export const routes = {
  "health": "/health",
  "convertImage": "/api/v1/vectorize",
  "getAllowance": "/api/v1/billing",
  "getVector": "/api/v1/files/{conversion_id}/{format}"
} as const;
export const publicOperations = [{"path":"/health","method":"GET"}] as const;
export const version = "0.5.0";
export const limits = {"bytes":10485760,"pixels":36000000,"side":8192,"tracingPixels":4000000,"tracingSide":4096} as const;
export const formats = ["svg","pdf","eps","dxf"] as const;
export const idempotencyPattern = "^[A-Za-z0-9._:-]{8,128}$";
