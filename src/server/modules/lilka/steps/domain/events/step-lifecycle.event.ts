export class StepStartedEvent {
  constructor(
    public readonly stepId: string,
    public readonly stepName: string,
    public readonly taskId: string,
  ) {}
}

export class StepCompletedEvent {
  constructor(
    public readonly stepId: string,
    public readonly stepName: string,
    public readonly taskId: string,
    public readonly agencyId: string | undefined,
    public readonly output: string,
  ) {}
}
