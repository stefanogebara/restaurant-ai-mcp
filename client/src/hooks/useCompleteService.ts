import { useMutation, useQueryClient } from '@tanstack/react-query';
import { invalidateDashboards } from './dashboardQueries';
import { hostAPI } from '../services/api';

interface CompleteServiceResponse {
  success: boolean;
  message?: string;
}

interface CompleteServiceInput {
  serviceRecordId: string;
  totalBill?: number;
}

export function useCompleteService() {
  const queryClient = useQueryClient();

  return useMutation<CompleteServiceResponse, Error, CompleteServiceInput>({
    mutationFn: async ({ serviceRecordId, totalBill }: CompleteServiceInput) => {
      const response = await hostAPI.completeService(serviceRecordId, totalBill);
      return response.data;
    },
    onSuccess: () => {
      invalidateDashboards(queryClient);
      queryClient.invalidateQueries({ queryKey: ['revenue-stats'] });
    },
  });
}
