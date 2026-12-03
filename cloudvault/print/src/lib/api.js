import axios from 'axios';

// The backend URL where the API lives
// When running locally, it defaults to localhost:3000
const developmentHost = ['localhost', '127.0.0.1'].includes(window.location.hostname);
const API_BASE_URL = (import.meta.env.VITE_API_URL || (developmentHost
  ? 'http://localhost:3000/api/v1'
  : 'https://cloudvault-storage.onrender.com/api/v1')).replace(/\/$/, '');

export const api = axios.create({
  baseURL: API_BASE_URL,
});

export const printApi = {
  getPrintJob: async (code) => {
    const response = await api.get(`/print/${code}`);
    return response.data;
  },
  
  deletePrintJob: async (code, deleteToken) => {
    const response = await api.delete(`/print/${code}`, { data: { deleteToken } });
    return response.data;
  },
  
  getPreview: async (code, fileId) => {
    const response = await api.get(`/print/${code}/preview`, {
      params: { fileId },
      responseType: 'blob',
    });
    return response.data;
  },
  getDownloadUrl: (code, fileId) => `${API_BASE_URL}/print/${code}/download?${new URLSearchParams({ fileId })}`,
};
