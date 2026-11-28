/** Local development: the API and the worker in one process (two pools, same as production otherwise). */
await import("./server");
await import("./worker");
export {};
