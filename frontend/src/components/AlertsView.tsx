import { BellRing, Check } from 'lucide-react';
import type { AlertItem } from '../types';

interface AlertsViewProps {
  alerts: AlertItem[];
  onAcknowledge: (id: number) => Promise<void>;
}

export function AlertsView({ alerts, onAcknowledge }: AlertsViewProps) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold text-slate-900">Expiry Alerts &amp; Reminders</h2>
          <p className="text-xs text-slate-500">
            Acknowledge alerts to clear notifications on the dashboard and silence the cabinet buzzer.
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
          {alerts.filter((a) => !a.acknowledgedAt).length} Active
        </span>
      </div>

      {alerts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center">
          <BellRing className="mx-auto h-8 w-8 text-slate-400" />
          <p className="mt-2 text-sm font-medium text-slate-700">No alerts generated</p>
          <p className="mt-1 text-xs text-slate-500">
            Medicines expiring within 30 days or already expired will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {alerts.map((alert) => {
            const isAck = Boolean(alert.acknowledgedAt);
            const badgeClass =
              alert.severity === 'CRITICAL'
                ? 'bg-rose-100 text-rose-800'
                : alert.severity === 'WARNING'
                ? 'bg-amber-100 text-amber-800'
                : 'bg-sky-100 text-sky-800';

            return (
              <div
                key={alert.id}
                className={`flex flex-col justify-between gap-3 rounded-xl border p-4 sm:flex-row sm:items-center ${
                  isAck ? 'border-slate-200 bg-slate-50 opacity-75' : 'border-slate-200 bg-white'
                }`}
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}>
                      {alert.severity}
                    </span>
                    <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                      {alert.compartmentCode}
                    </span>
                    <span className="text-xs text-slate-400">{alert.alertDate}</span>
                    {isAck && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-700">
                        Acknowledged
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 text-sm font-medium text-slate-900">{alert.message}</p>
                  {alert.expiryDate && (
                    <p className="mt-0.5 text-xs text-slate-500">
                      Expiry: {alert.expiryDate} {alert.batchNumber ? `• Batch ${alert.batchNumber}` : ''}
                    </p>
                  )}
                </div>

                {!isAck && (
                  <button
                    type="button"
                    onClick={() => onAcknowledge(alert.id)}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Acknowledge
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
