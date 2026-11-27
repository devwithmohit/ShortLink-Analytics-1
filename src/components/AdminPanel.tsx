import React, { useState, useEffect } from 'react';
import { 
  Users, ShieldAlert, Terminal, RefreshCw, Trash2, 
  UserX, UserCheck, AlertTriangle, Database, Activity, 
  Layers, Lock, HelpCircle
} from 'lucide-react';
import { motion } from 'motion/react';
import { User, SystemLog, SystemMetrics } from '../types';

interface AdminPanelProps {
  token: string;
}

export default function AdminPanel({ token }: AdminPanelProps) {
  const [users, setUsers] = useState<User[]>([]);
  const [metrics, setMetrics] = useState<SystemMetrics | null>(null);
  const [logs, setLogs] = useState<SystemLog[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [logFilter, setLogFilter] = useState<string>('all');

  const fetchAdminData = async () => {
    setIsLoading(true);
    try {
      // 1. Fetch system users
      const usersRes = await fetch('/api/admin/users', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (usersRes.ok) {
        const usersData = await usersRes.json();
        setUsers(usersData);
      }

      // 2. Fetch admin overview analytics (metrics + logs)
      const analyticsRes = await fetch('/api/admin/analytics', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (analyticsRes.ok) {
        const analyticsData = await analyticsRes.json();
        const metricsData = analyticsData.metrics || {
          totalSystemUsers: analyticsData.totalUsers ?? 0,
          totalSystemUrls: analyticsData.totalUrls ?? 0,
          totalSystemClicks: analyticsData.totalClicks ?? 0,
          totalSystemApiKeys: analyticsData.totalApiKeys ?? 0,
          pendingQueueJobs: analyticsData.pendingQueueJobs ?? 0,
        };
        setMetrics(metricsData);
        setLogs(analyticsData.logs || []);
      }
    } catch (err) {
      console.error('Failed to query admin control credentials', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchAdminData();
  }, []);

  // Block or Unblock user account
  const handleToggleBlockUser = async (user: User) => {
    const shouldBlock = !user.isBlocked;
    if (!window.confirm(`Are you sure you want to ${shouldBlock ? 'suspend' : 're-activate'} ${user.email}?`)) {
      return;
    }

    try {
      const res = await fetch(`/api/admin/users/${user.id}/block`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ isBlocked: shouldBlock })
      });

      if (res.ok) {
        fetchAdminData();
      } else {
        const data = await res.json();
        alert(data.message || 'Action failed');
      }
    } catch (err) {
      console.error('Failed to modify block state', err);
    }
  };

  // Delete User completely
  const handleDeleteUser = async (userId: string) => {
    if (!window.confirm('WARNING: Completely deleting a user removes their credentials, revokes their API keys, and soft-deletes all their active shortened URLs. Proceed?')) {
      return;
    }

    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });

      if (res.ok) {
        fetchAdminData();
      } else {
        const data = await res.json();
        alert(data.message || 'Action failed');
      }
    } catch (err) {
      console.error('Failed to delete user account', err);
    }
  };

  // Filtering logs
  const filteredLogs = logs.filter(log => {
    if (logFilter === 'all') return true;
    return log.level === logFilter;
  });

  return (
    <div id="admin-panel-container" className="max-w-6xl mx-auto px-4 py-8 space-y-12">
      
      {/* Header */}
      <div className="flex justify-between items-center border-b border-slate-900 pb-6">
        <div>
          <h1 className="text-2xl font-bold font-sans text-slate-100 flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-indigo-400" />
            <span>Core Administration Matrix</span>
          </h1>
          <p className="text-xs text-slate-400">Suspend/prune user registers, inspect overall DB indexes, and read logs.</p>
        </div>
        <button 
          onClick={fetchAdminData}
          disabled={isLoading}
          className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-300 hover:text-white transition cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Overview Analytics Metrics */}
      {metrics && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
          <div className="bg-slate-900/30 border border-slate-900 rounded-xl p-5 space-y-1.5 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-mono text-slate-500">Global Users</span>
              <div className="text-xl font-bold text-slate-200">{metrics.totalSystemUsers}</div>
            </div>
            <Users className="w-8 h-8 text-indigo-500/20" />
          </div>

          <div className="bg-slate-900/30 border border-slate-900 rounded-xl p-5 space-y-1.5 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-mono text-slate-500">Global Shortlinks</span>
              <div className="text-xl font-bold text-slate-200">{metrics.totalSystemUrls}</div>
            </div>
            <Database className="w-8 h-8 text-indigo-500/20" />
          </div>

          <div className="bg-slate-900/30 border border-slate-900 rounded-xl p-5 space-y-1.5 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-mono text-slate-500">Global Click Logs</span>
              <div className="text-xl font-bold text-slate-200">{metrics.totalSystemClicks}</div>
            </div>
            <Activity className="w-8 h-8 text-indigo-500/20" />
          </div>

          <div className="bg-slate-900/30 border border-slate-900 rounded-xl p-5 space-y-1.5 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-mono text-slate-500">Global API Keys</span>
              <div className="text-xl font-bold text-slate-200">{metrics.totalSystemApiKeys}</div>
            </div>
            <Layers className="w-8 h-8 text-indigo-500/20" />
          </div>

          <div className="bg-slate-900/30 border border-slate-900 rounded-xl p-5 space-y-1.5 flex items-center justify-between">
            <div>
              <span className="text-[10px] font-mono text-slate-500">Queue Jobs</span>
              <div className="text-xl font-bold text-slate-200">{metrics.pendingQueueJobs ?? 0}</div>
            </div>
            <Terminal className="w-8 h-8 text-indigo-500/20" />
          </div>
        </div>
      )}

      {/* Admin Operations Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* User Account Registry list */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-slate-900/20 border border-slate-900 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-slate-200 flex items-center gap-2 border-b border-slate-900 pb-3">
              <Users className="w-4 h-4 text-indigo-400" />
              <span>User Registers Registry ({users.length})</span>
            </h2>

            {users.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-6">No users found.</p>
            ) : (
              <div className="space-y-3.5">
                {users.map((u) => (
                  <div 
                    key={u.id} 
                    className={`p-4 rounded-xl border transition-all ${
                      u.isBlocked ? 'bg-red-950/5 border-red-900/20' : 'bg-slate-950 border-slate-900'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-slate-200 text-sm">{u.name}</span>
                          <span className={`px-1.5 py-0.5 rounded text-[9px] font-mono ${
                            u.role === 'admin' ? 'bg-indigo-950 text-indigo-400 border border-indigo-900' : 'bg-slate-900 text-slate-400'
                          }`}>
                            {u.role.toUpperCase()}
                          </span>
                          {u.isBlocked && (
                            <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-red-950 text-red-400 border border-red-900 flex items-center gap-1">
                              <AlertTriangle className="w-2 h-2" />
                              <span>SUSPENDED</span>
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 truncate font-mono">{u.email}</div>
                        <div className="text-[10px] font-mono text-slate-500">Registered: {new Date(u.createdAt).toLocaleString()}</div>
                      </div>

                      {/* Admin Tools */}
                      {u.id !== 'admin-1' && (
                        <div className="flex items-center gap-2 self-end sm:self-auto">
                          <button
                            onClick={() => handleToggleBlockUser(u)}
                            className={`p-1.5 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 border cursor-pointer transition ${
                              u.isBlocked ? 
                              'bg-emerald-950/20 hover:bg-emerald-950/40 border-emerald-900/50 text-emerald-400' : 
                              'bg-red-950/20 hover:bg-red-950/40 border-red-900/50 text-red-400'
                            }`}
                            title={u.isBlocked ? 'Re-activate Account' : 'Suspend Account'}
                          >
                            {u.isBlocked ? (
                              <>
                                <UserCheck className="w-3.5 h-3.5" />
                                <span>Re-activate</span>
                              </>
                            ) : (
                              <>
                                <UserX className="w-3.5 h-3.5" />
                                <span>Suspend</span>
                              </>
                            )}
                          </button>
                          
                          <button
                            onClick={() => handleDeleteUser(u.id)}
                            className="p-1.5 rounded-lg border border-red-900/50 hover:bg-red-950/30 text-red-400 hover:text-red-300 transition cursor-pointer"
                            title="Completely Purge User"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Live system logs Terminal */}
        <div className="space-y-4">
          <div className="bg-slate-950 rounded-xl border border-slate-900 overflow-hidden flex flex-col h-[500px]">
            {/* Terminal Header */}
            <div className="bg-slate-900 border-b border-slate-850 px-4 py-3 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-slate-300 font-mono">
                <Terminal className="w-4 h-4 text-emerald-400 animate-pulse" />
                <span>sys_logger.sh</span>
              </div>
              <select
                value={logFilter}
                onChange={(e) => setLogFilter(e.target.value)}
                className="bg-slate-950 border border-slate-800 text-[10px] rounded px-1.5 py-0.5 text-slate-400 focus:outline-none font-mono"
              >
                <option value="all">ALL LEVELS</option>
                <option value="info">INFO</option>
                <option value="warn">WARN</option>
                <option value="error">ERROR</option>
                <option value="auth">AUTH</option>
                <option value="api">API</option>
                <option value="admin">ADMIN</option>
              </select>
            </div>

            {/* Terminal Body */}
            <div className="flex-1 p-4 overflow-y-auto space-y-2 font-mono text-[10.5px] leading-relaxed">
              {filteredLogs.length === 0 ? (
                <p className="text-slate-600 text-center py-12 italic">No matching logs captured.</p>
              ) : (
                filteredLogs.map((log) => {
                  let badgeColor = 'text-slate-400';
                  if (log.level === 'error') badgeColor = 'text-red-400 font-bold';
                  else if (log.level === 'warn') badgeColor = 'text-amber-400';
                  else if (log.level === 'auth') badgeColor = 'text-indigo-400';
                  else if (log.level === 'api') badgeColor = 'text-teal-400';
                  else if (log.level === 'admin') badgeColor = 'text-purple-400';

                  return (
                    <div key={log.id} className="border-b border-slate-900/50 pb-1 flex flex-col gap-0.5">
                      <div className="flex justify-between items-start gap-4">
                        <span className="text-slate-600">[{new Date(log.timestamp).toLocaleTimeString()}]</span>
                        <span className={`${badgeColor} uppercase text-[9px] px-1 bg-slate-900 rounded border border-slate-850/50`}>
                          {log.level}
                        </span>
                      </div>
                      <p className="text-slate-300 select-text break-words">{log.message}</p>
                      
                      {/* Dynamic nested logs payloads (e.g. forgot password token code) */}
                      {log.metadata && Object.keys(log.metadata).length > 0 && (
                        <pre className="text-[9px] text-slate-500 bg-slate-900/40 p-1 rounded overflow-x-auto mt-0.5 max-h-12 border border-slate-900/30 select-text">
                          {JSON.stringify(log.metadata)}
                        </pre>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
          
          <div className="bg-slate-900/30 border border-slate-900 rounded-xl p-4 flex gap-3 text-xs text-slate-400">
            <HelpCircle className="w-5 h-5 text-indigo-400 flex-shrink-0" />
            <div>
              <span className="font-semibold text-slate-300 font-sans">Testing Password Recovery?</span>
              <p className="mt-1 leading-relaxed">
                If you request a forgot-password reset code, the generated secure code is outputted in the logger terminal in real-time. Use it inside the confirmation panel!
              </p>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
