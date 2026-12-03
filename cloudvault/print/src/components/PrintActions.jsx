import React, { useEffect, useState } from 'react';
import { ArrowLeft, Download, Printer, FileText, ChevronDown, ChevronUp } from 'lucide-react';
import { printApi } from '../lib/api';

function PrintPreview({ code, file }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl;
    printApi.getPreview(code, file.id).then((blob) => {
      if (!active) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
    }).catch(() => {
      if (active) setError(true);
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [code, file.id]);

  if (error) return <p role="alert">Preview could not be loaded. Download the file to print it.</p>;
  if (!url) return <p role="status">Loading preview?</p>;
  return (
    <>
      {file.mimeType === 'application/pdf' ? (
        <iframe src={url} title={file.fileName} style={{ width: '100%', height: '85%', border: 0 }} />
      ) : (
        <img src={url} alt={file.fileName} style={{ width: '100%', height: '85%', objectFit: 'contain' }} />
      )}
      <a href={url} target="_blank" rel="noopener noreferrer">Open preview to print</a>
    </>
  );
}

const PrintActions = ({ job, onBack }) => {
  const [expandedFileId, setExpandedFileId] = useState(job.files[0]?.id || null);

  const formatSize = (bytes) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  return (
    <div className="card" style={{ maxWidth: '600px', margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '1rem' }}>
        <button onClick={onBack} className="btn btn-secondary" style={{ padding: '0.5rem' }}>
          <ArrowLeft size={20} />
        </button>
        <div style={{ flex: 1 }}>
          <h2 style={{ margin: 0 }}>Print Job {job.code}</h2>
          <p style={{ fontSize: '0.875rem' }}>
            {job.files.length} files • Expires in 24h
          </p>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        {job.files.map((file) => {
          const isPdf = file.mimeType === 'application/pdf';
          const isImage = /^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(file.mimeType);
          const canPreview = isPdf || isImage;
          const isExpanded = expandedFileId === file.id;

          return (
            <div key={file.id} style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', overflow: 'hidden' }}>
              <div 
                style={{ 
                  padding: '1rem', 
                  display: 'flex', 
                  alignItems: 'center', 
                  justifyContent: 'space-between',
                  background: isExpanded ? 'var(--surface-hover)' : 'transparent',
                  cursor: 'pointer'
                }}
                onClick={() => setExpandedFileId(isExpanded ? null : file.id)}
              >
                <div style={{ overflow: 'hidden' }}>
                  <p style={{ fontWeight: 600, margin: 0, textOverflow: 'ellipsis', whiteSpace: 'nowrap', overflow: 'hidden' }}>
                    {file.fileName}
                  </p>
                  <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: 0 }}>
                    {formatSize(parseInt(file.fileSize))}
                  </p>
                </div>
                {isExpanded ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
              </div>

              {isExpanded && (
                <div style={{ padding: '1rem', borderTop: '1px solid var(--border)' }}>
                  {canPreview ? (
                    <div className="preview-container" style={{ height: '40vh', marginBottom: '1rem' }}>
                      <PrintPreview code={job.code} file={file} />
                    </div>
                  ) : (
                    <div className="preview-container" style={{ height: '20vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1rem', marginBottom: '1rem' }}>
                      <FileText size={48} style={{ color: 'var(--text-secondary)' }} />
                      <p style={{ fontSize: '0.875rem' }}>Preview not available for this file type.</p>
                    </div>
                  )}
                  
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    {canPreview && (
                      <span><Printer size={16} /> Use your browser?s print menu in the preview.</span>
                    )}
                    <a href={printApi.getDownloadUrl(job.code, file.id)} className="btn btn-secondary" style={{ textDecoration: 'none' }}>
                      <Download size={16} /> Download
                    </a>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

    </div>
  );
};

export default PrintActions;
