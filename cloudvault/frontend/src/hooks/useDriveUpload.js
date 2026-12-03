import { useState } from "react";
import { uploadFileWithProgress } from "../lib/api.js";
import { uploadWithFolderStructure } from "../lib/folderUpload.js";

export default function useDriveUpload({ token, api, currentFolder, notify, onComplete }) {
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  const uploadSingleFile = async (file, folderId, onProgress) => {
    if (!token) {
      throw new Error("Authentication token missing. Please log in again.");
    }

    const fd = new FormData();
    fd.append("file", file);
    if (folderId) fd.append("folderId", folderId);

    return uploadFileWithProgress("/files/upload", fd, token, onProgress);
  };

  const createFolderApi = async (name, parentId) => {
    return api("/folders", {
      method: "POST",
      body: JSON.stringify({ name, parentId: parentId || null }),
    });
  };

  const uploadFiles = async (fileList, fromFolder = false) => {
    if (!token) {
      notify("Please log in again to upload files.", "error");
      return;
    }
    const arr = Array.from(fileList || []);
    if (!arr.length) return;

    setUploading(true);
    setUploadProgress(0);
    let successCount = 0;
    try {
      if (fromFolder && arr.some((f) => f.webkitRelativePath)) {
        await uploadWithFolderStructure(arr, {
          baseFolderId: currentFolder,
          createFolder: createFolderApi,
          uploadFile: async (file, folderId) => {
            await uploadSingleFile(file, folderId, setUploadProgress);
            successCount++;
          },
          onProgress: setUploadProgress,
        });
      } else {
        for (let i = 0; i < arr.length; i++) {
          try {
            await uploadSingleFile(arr[i], currentFolder, (pct) => {
              const overall = Math.round(((i + pct / 100) / arr.length) * 100);
              setUploadProgress(overall);
            });
            successCount++;
          } catch (e) {
            notify(`Failed to upload "${arr[i].name}": ${e.message}`, "error");
          }
        }
      }
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setUploading(false);
      setUploadProgress(0);
      onComplete();
      if (successCount > 0) notify(`${successCount} file(s) uploaded successfully!`, "success");
    }
  };

  return { uploading, uploadProgress, uploadFiles };
}
