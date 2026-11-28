import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { BrowserRouter } from 'react-router-dom';
import { WorkQueuePage } from '../features/department/components/WorkQueuePage';
import { OverviewPage } from '../features/department/components/OverviewPage';
import { caseOperationsService } from '../services/CaseOperationsService';

afterEach(() => { vi.restoreAllMocks(); });

describe('staff live data failure presentation', () => {
  it('shows a retryable queue error rather than claiming there are no complaints', async () => {
    const request = vi.spyOn(caseOperationsService, 'listDepartmentCases').mockRejectedValue(new Error('Unavailable'));
    render(<BrowserRouter><WorkQueuePage departmentId="kmc" onOpenCase={() => {}} /></BrowserRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Work queue could not be loaded');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(request.mock.calls.length).toBeGreaterThan(1));
  });

  it('shows an overview error rather than reporting false zero metrics', async () => {
    const request = vi.spyOn(caseOperationsService, 'getDepartmentWorkSummary').mockRejectedValue(new Error('Unavailable'));
    render(<BrowserRouter><OverviewPage departmentId="kmc" departmentName="KMC" onNavigate={() => {}} onSelectCase={() => {}} /></BrowserRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Department overview could not be loaded');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(request.mock.calls.length).toBeGreaterThan(1));
  });
});
