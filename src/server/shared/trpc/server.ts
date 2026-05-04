import { t } from "./trpc-instance";
import * as routers from "./routers";

const appRouter = t.router(routers);

export type AppRouter = typeof appRouter;
