import { Module } from '@nestjs/common';
import { BrowserRouter } from './browser.router';
import { BrowserService } from './browser.service';

@Module({
  providers: [BrowserService, BrowserRouter],
  exports: [BrowserService],
})
export class BrowserModule {}
