import { HttpResponse } from 'msw';

export const problem = (status: number, title: string, detail?: string) =>
  HttpResponse.json({ title, status, ...(detail && { detail }) }, { status });
