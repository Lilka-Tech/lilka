import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Repository } from 'typeorm';
import { ToolCallPermissionEntity } from '../entities/tool-call-permission.entity';

export abstract class ToolCallPermissionRepository {
  abstract givePermission(permission: ToolCallPermissionEntity): Promise<ToolCallPermissionEntity>;
  abstract removePermission(entity: ToolCallPermissionEntity): Promise<void>;
}
