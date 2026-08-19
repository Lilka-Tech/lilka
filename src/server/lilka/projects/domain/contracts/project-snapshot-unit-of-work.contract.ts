export abstract class ProjectSnapshotUnitOfWorkContract {
  abstract run<TContext extends object, TResult>(context: TContext, work: (transactionalContext: TContext) => Promise<TResult>): Promise<TResult>;
}
