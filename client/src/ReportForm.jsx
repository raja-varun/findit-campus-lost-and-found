import { useEffect, useState } from 'react';
import { apiRequest, errorMessage, useResource } from './api.js';
import { LoadState } from './LoadState.jsx';
import { canEdit, canMatch, categories, label } from './report-fields.js';

const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata', dateStyle: 'short' });
const maxImageBytes = 5 * 1024 * 1024;

function ReportEditor({ report, kind, onSaved }) {
  const [savedId, setSavedId] = useState(report?.id);
  const [selection, setSelection] = useState(null);
  const file = selection?.file;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [remove, setRemove] = useState(false);

  useEffect(() => () => {
    if (selection) URL.revokeObjectURL(selection.url);
  }, [selection]);

  async function submit(event) {
    event.preventDefault();
    if (file?.size > maxImageBytes) {
      setError('Choose an image no larger than 5 MiB.');
      return;
    }
    const fields = new FormData(event.currentTarget);
    const data = Object.fromEntries(['title', 'description', 'category', 'location', 'occurredOn'].map((field) => [field, fields.get(field)]));
    setPending(true);
    setError('');
    let persisted;
    try {
      const payload = savedId ? await apiRequest(`/items/${savedId}`, { method: 'PATCH', body: data })
        : await apiRequest('/items', { method: 'POST', body: { ...data, kind } });
      persisted = payload.data.id;
      setSavedId(persisted);
      if (file) {
        const body = new FormData();
        body.set('image', file);
        await apiRequest(`/items/${persisted}/image`, { method: 'PUT', body });
      } else if (remove) {
        await apiRequest(`/items/${persisted}/image`, { method: 'DELETE' });
      }
      onSaved(persisted, report ? 'Report updated.' : 'Report published.');
    } catch (error) {
      setError(persisted ? `Report saved. The image change failed. ${errorMessage(error)}` : errorMessage(error));
    } finally {
      setPending(false);
    }
  }

  const imageUrl = selection?.url || (!remove && report?.image?.url);
  return (
    <>
      <a className="back-link" href={savedId ? `#/my-reports/${savedId}` : '#/'}>← {savedId ? 'View report' : 'Browse reports'}</a>
      <section className="editor panel" aria-labelledby="editor-title">
        <div className="page-heading"><h1 id="editor-title">{report ? 'Edit report' : `Report a ${kind} item`}</h1></div>
        <form onSubmit={submit}>
          <fieldset disabled={pending}>
            <div className="editor-grid">
              <div className="editing-fields">
                <label className="field">Item title<input name="title" required minLength={3} maxLength={100} defaultValue={report?.title} placeholder="e.g. Blue water bottle" /></label>
                <label className="field">Description<textarea name="description" required minLength={10} maxLength={1000} rows={5} defaultValue={report?.description} placeholder="Describe the item and where you last saw or found it." /></label>
                <div className="double-fields">
                  <div className="field"><label htmlFor="report-category">Category</label><select id="report-category" name="category" required defaultValue={report?.category ?? ''}>
                    <option value="" disabled>Choose a category</option>{categories.map((value) => <option key={value} value={value}>{label(value)}</option>)}
                  </select></div>
                  <label className="field">Incident date<input name="occurredOn" type="date" required max={dateFormat.format(new Date())} defaultValue={report?.occurredOn} /></label>
                </div>
                <label className="field">Location<input name="location" required minLength={2} maxLength={100} defaultValue={report?.location} placeholder="e.g. Main Library" /></label>
              </div>
              <div className="image-field">
                <label className="field">Item image <span className="muted">Optional</span><input name="image" type="file" accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => {
                    const file = event.target.files[0];
                    setSelection(file ? { file, url: URL.createObjectURL(file) } : null);
                    setRemove(false);
                  }} aria-describedby="image-help" /></label>
                <p id="image-help">JPEG, PNG or WebP up to 5 MiB. Only include the item and keep private details out of the photo.</p>
                {imageUrl && <img src={imageUrl} alt={file ? 'Selected item image preview' : report.image.alt} className="image-preview" />}
                {report?.image && !file && <label className="check"><input type="checkbox" checked={remove} onChange={(event) => setRemove(event.target.checked)} /> Remove current image</label>}
              </div>
            </div>
            <div className="actions editor-actions"><button type="submit">{pending ? 'Saving…' : savedId ? 'Save changes' : 'Publish report'}</button></div>
          </fieldset>
        </form>
        <p className="account-error" role="alert">{error}</p>
      </section>
    </>
  );
}

export function ReportForm({ id, kind, onSaved }) {
  const result = useResource(id ? `/me/items/${id}` : null);
  if (id && !result.data) return <LoadState result={result} />;
  if (result.data && !canEdit(result.data)) return <p role="alert">
    {canMatch(result.data) && result.data.hasPendingClaims ? 'Review pending ownership claims before editing this report.' : 'Only open, visible reports can be edited.'}
  </p>;
  return <ReportEditor report={result.data} kind={result.data?.kind ?? kind} onSaved={onSaved} />;
}
