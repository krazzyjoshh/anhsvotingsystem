import { getToken } from './api';

export async function downloadAdminCsv(path,filename) {
  const response = await fetch(`/api/admin/${path}`,{headers:{Authorization:`Bearer ${getToken()}`}});
  if (!response.ok) throw new Error('Export failed. Please sign in again.');
  const url = URL.createObjectURL(await response.blob());
  const anchor = document.createElement('a');
  anchor.href=url; anchor.download=filename; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}
