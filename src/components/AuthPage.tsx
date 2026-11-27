import React, { useState } from 'react';
import { Mail, Lock, User, Eye, EyeOff, KeyRound, ArrowLeft, RefreshCw, HelpCircle } from 'lucide-react';
import { motion } from 'motion/react';

interface AuthPageProps {
  onAuthSuccess: (token: string, user: { id: string; email: string; name: string; role: 'user' | 'admin' }) => void;
  onNavigate: (tab: string) => void;
}

export default function AuthPage({ onAuthSuccess, onNavigate }: AuthPageProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg('');
    setSuccessMsg('');

    try {
      if (mode === 'login') {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Login failed');

        localStorage.setItem('slk_token', data.token);
        localStorage.setItem('slk_refresh', data.refreshToken);
        onAuthSuccess(data.token, data.user);
        onNavigate('dashboard');
      } 
      
      else if (mode === 'register') {
        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, email, password })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Registration failed');

        localStorage.setItem('slk_token', data.token);
        localStorage.setItem('slk_refresh', data.refreshToken);
        onAuthSuccess(data.token, data.user);
        onNavigate('dashboard');
      } 
      
      else if (mode === 'forgot') {
        const res = await fetch('/api/auth/forgot-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Failed to request reset');

        setSuccessMsg(data.message);
        setMode('reset');
      } 
      
      else if (mode === 'reset') {
        const res = await fetch('/api/auth/reset-password', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, code: resetCode, newPassword })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message || 'Reset failed');

        setSuccessMsg(data.message || 'Password reset successful. Please sign in.');
        setMode('login');
        setPassword('');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Action failed');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div id="auth-page-container" className="max-w-md mx-auto px-4 py-16 md:py-24">
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        className="bg-slate-900 border border-slate-800 rounded-2xl p-8 shadow-2xl"
      >
        <div className="text-center space-y-2 mb-8">
          <h2 className="text-2xl font-bold font-sans text-slate-100">
            {mode === 'login' && 'Welcome Back'}
            {mode === 'register' && 'Create Account'}
            {mode === 'forgot' && 'Reset Password'}
            {mode === 'reset' && 'Confirm Reset'}
          </h2>
          <p className="text-xs text-slate-400 font-sans">
            {mode === 'login' && 'Access your shortlinks and custom statistics.'}
            {mode === 'register' && 'Start creating, securing, and tracking dynamic links.'}
            {mode === 'forgot' && 'Provide your email to receive a local recovery token.'}
            {mode === 'reset' && 'Verify your dispatched token code to update passwords.'}
          </p>
        </div>

        {errorMsg && (
          <div className="mb-4 p-3 rounded-lg bg-red-950/40 border border-red-900/50 text-red-400 text-xs font-mono">
            {errorMsg}
          </div>
        )}

        {successMsg && (
          <div className="mb-4 p-3 rounded-lg bg-emerald-950/40 border border-emerald-900/50 text-emerald-400 text-xs font-mono">
            {successMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label className="block text-xs font-mono text-slate-400 mb-1.5">Full Name</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-slate-500"><User className="w-4 h-4" /></span>
                <input
                  type="text"
                  required
                  placeholder="John Doe"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-4 py-2.5 text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 text-sm"
                />
              </div>
            </div>
          )}

          {(mode === 'login' || mode === 'register' || mode === 'forgot' || mode === 'reset') && (
            <div>
              <label className="block text-xs font-mono text-slate-400 mb-1.5">Email Address</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-slate-500"><Mail className="w-4 h-4" /></span>
                <input
                  type="email"
                  required
                  disabled={mode === 'reset'}
                  placeholder="name@company.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-4 py-2.5 text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 text-sm disabled:opacity-50"
                />
              </div>
            </div>
          )}

          {mode === 'reset' && (
            <div>
              <label className="block text-xs font-mono text-slate-400 mb-1.5">Reset verification code</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-slate-500"><KeyRound className="w-4 h-4" /></span>
                <input
                  type="text"
                  required
                  placeholder="6-LETTER-CODE"
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-4 py-2.5 text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 text-sm font-mono uppercase"
                />
              </div>
              <p className="text-[10px] text-indigo-400 mt-1 font-mono">
                💡 Note: Dispatched code is visible in the active Platform Log viewer on the admin screen!
              </p>
            </div>
          )}

          {(mode === 'login' || mode === 'register') && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-mono text-slate-400">Password</label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => setMode('forgot')}
                    className="text-xs text-indigo-400 hover:text-indigo-300 font-sans cursor-pointer"
                  >
                    Forgot?
                  </button>
                )}
              </div>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-slate-500"><Lock className="w-4 h-4" /></span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-10 py-2.5 text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-3 text-slate-500 hover:text-slate-300 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          {mode === 'reset' && (
            <div>
              <label className="block text-xs font-mono text-slate-400 mb-1.5">New Password</label>
              <div className="relative">
                <span className="absolute left-3 top-2.5 text-slate-500"><Lock className="w-4 h-4" /></span>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  placeholder="••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-10 py-2.5 text-slate-100 placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-indigo-500/50 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-3 text-slate-500 hover:text-slate-300 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isLoading}
            className="w-full bg-indigo-600 hover:bg-indigo-500 text-white font-medium rounded-xl py-2.5 px-4 transition-all duration-150 flex items-center justify-center gap-2 text-sm disabled:opacity-50 cursor-pointer pt-3"
          >
            {isLoading ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <>
                {mode === 'login' && 'Sign In'}
                {mode === 'register' && 'Register'}
                {mode === 'forgot' && 'Send Code'}
                {mode === 'reset' && 'Confirm Password Reset'}
              </>
            )}
          </button>
        </form>

        <div className="mt-6 border-t border-slate-800 pt-6 text-center text-xs">
          {mode === 'login' && (
            <p className="text-slate-400">
              Don't have an account?{' '}
              <button
                onClick={() => setMode('register')}
                className="text-indigo-400 hover:text-indigo-300 font-semibold cursor-pointer"
              >
                Sign Up
              </button>
            </p>
          )}

          {mode === 'register' && (
            <p className="text-slate-400">
              Already have an account?{' '}
              <button
                onClick={() => setMode('login')}
                className="text-indigo-400 hover:text-indigo-300 font-semibold cursor-pointer"
              >
                Sign In
              </button>
            </p>
          )}

          {(mode === 'forgot' || mode === 'reset') && (
            <button
              onClick={() => { setMode('login'); setErrorMsg(''); setSuccessMsg(''); }}
              className="inline-flex items-center gap-1.5 text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Login</span>
            </button>
          )}
        </div>
      </motion.div>
      
      {/* Informative Help Card for Demonstration */}
      <div className="mt-6 bg-slate-900/50 border border-slate-900 rounded-xl p-4 flex gap-3 text-xs text-slate-400">
        <HelpCircle className="w-5 h-5 text-indigo-400 flex-shrink-0" />
        <div>
          <span className="font-semibold text-slate-300">Quick Testing Accounts:</span>
          <ul className="list-disc list-inside mt-1 space-y-1 font-mono text-[11px]">
            <li>Admin: <span className="text-slate-200">admin@slk.io</span> / <span className="text-slate-200">admin123</span></li>
            <li>User: <span className="text-slate-200">demo@slk.io</span> / <span className="text-slate-200">password</span></li>
          </ul>
        </div>
      </div>
    </div>
  );
}
