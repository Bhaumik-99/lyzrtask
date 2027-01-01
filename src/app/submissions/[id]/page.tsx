import React from 'react';
import { SubmissionWorkspace } from '@/components/SubmissionWorkspace';

export default async function SubmissionDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <SubmissionWorkspace submissionId={id} />;
}
