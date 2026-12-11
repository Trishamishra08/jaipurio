/** "5 min ago", "Today, 3:40 pm", "Yesterday, 9:05 am", "8 Dec 2026, 4:10 pm" (QA 68). */
export const friendlyTime = (value) => {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  const mins = Math.round((Date.now() - d.getTime()) / 60000);
  const clock = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  const today = new Date();
  const yest = new Date(); yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `Today, ${clock}`;
  if (d.toDateString() === yest.toDateString()) return `Yesterday, ${clock}`;
  return `${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}, ${clock}`;
};

export default friendlyTime;
