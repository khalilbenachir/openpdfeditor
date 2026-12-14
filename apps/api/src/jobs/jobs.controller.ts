import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Req,
  Res,
  Sse,
  type MessageEvent,
} from '@nestjs/common';
import type { CreateJobResponse, JobStatus } from '@ope/jobs';
import type { Request, Response } from 'express';
import { Observable } from 'rxjs';
import { JobsService } from './jobs.service';

/** How often an open event stream looks at the job. */
const POLL_MS = 500;

@Controller('jobs')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  /** Step 1: tool, options and file sizes in; job id and upload links out. */
  @Post()
  @HttpCode(201)
  create(@Body() body: unknown, @Req() req: Request): Promise<CreateJobResponse> {
    return this.jobs.create(body, req.ip ?? 'unknown');
  }

  /** Step 2: after the uploads. */
  @Post(':id/start')
  @HttpCode(200)
  start(@Param('id') id: string): Promise<JobStatus> {
    return this.jobs.start(id);
  }

  /** Polling (the fallback when event streams do not get through). */
  @Get(':id')
  status(@Param('id') id: string): Promise<JobStatus> {
    return this.jobs.status(id);
  }

  /** Server-sent events: the job's status each time it changes, until it ends. */
  @Sse(':id/events')
  async events(@Param('id') id: string): Promise<Observable<MessageEvent>> {
    const first = await this.jobs.status(id); // 404 before the stream starts
    return new Observable<MessageEvent>((sub) => {
      let last = '';
      let stopped = false;
      let timer: NodeJS.Timeout | undefined;
      const send = (s: JobStatus) => {
        // Download links change on every read; compare without them.
        const key = JSON.stringify({ ...s, outputs: s.outputs?.map((o) => o.name) });
        if (key !== last) {
          last = key;
          sub.next({ type: 'status', data: s });
        }
        if (this.jobs.isFinal(s)) {
          stopped = true;
          sub.complete();
        }
      };
      const tick = async () => {
        try {
          send(await this.jobs.status(id));
        } catch (e) {
          stopped = true;
          sub.error(e);
        }
        if (!stopped) timer = setTimeout(() => void tick(), POLL_MS);
      };
      send(first);
      if (!stopped) timer = setTimeout(() => void tick(), POLL_MS);
      return () => {
        stopped = true;
        clearTimeout(timer);
      };
    });
  }

  /** A redirect to output `n` (links in the status expire; this one is made fresh). */
  @Get(':id/download/:n')
  async download(
    @Param('id') id: string,
    @Param('n', ParseIntPipe) n: number,
    @Res() res: Response,
  ) {
    res.redirect(302, await this.jobs.downloadUrl(id, n));
  }
}
