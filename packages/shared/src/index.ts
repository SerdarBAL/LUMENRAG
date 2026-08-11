/**
 * The contract between the frontend, the API and the MCP server.
 *
 * Everything here is defined once as a Zod schema and the TypeScript type is inferred
 * from it. That means a single definition gives us both runtime validation (the API
 * rejects malformed input) and compile-time types (the frontend cannot read a field
 * that does not exist). If a response shape changes, both sides fail to compile.
 */

export * from "./admin";
export * from "./auth";
export * from "./chat";
export * from "./corpus";
export * from "./http";
export * from "./search";
