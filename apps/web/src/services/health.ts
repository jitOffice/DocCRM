import axios from 'axios';
import type { ApiResponse, HealthReport } from '@doccrm/shared';

const healthClient = axios.create({
  timeout: 10000,
});

export async function fetchDependencies(): Promise<HealthReport> {
  const response = await healthClient.get<ApiResponse<HealthReport>>('/health/dependencies');

  if (response.data.code !== 0) {
    throw new Error(response.data.message);
  }

  return response.data.data;
}
