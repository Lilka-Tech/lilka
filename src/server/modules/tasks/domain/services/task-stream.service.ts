import { EventEmitter, on } from 'node:events';
import { Injectable } from '@nestjs/common';
import { TaskEntity } from '../entities/task.entity';

@Injectable()
export class TaskStreamService {
  private readonly emitter = new EventEmitter();

  publish(task: TaskEntity) {
    this.emitter.emit('task.stream', task);
  }

  async *subscribe(): AsyncIterable<TaskEntity> {
    const iterator = on(this.emitter, 'task.stream');

    for await (const [task] of iterator) {
      yield task as TaskEntity;
    }
  }
}
