import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Mail, Shield } from 'lucide-react';
import { cn } from '../lib/utils';
import { useUnreadCounts } from '../hooks/useUnreadCounts';
import { useAuth } from '../auth/hooks/AuthContext';

interface HeaderProps {
  title?: string;
  onMenuClick: () => void;
}

export function Header({
  onMenuClick,
}: HeaderProps) {
  const navigate = useNavigate();
  const { unreadMessages, unreadNotifications } = useUnreadCounts();
  const { user } = useAuth();
  const isAdmin = (user as any)?.role === 'admin';
  const badge = (n: number) => (n > 9 ? '9+' : String(n));
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 10);
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <header className={cn(
      'sticky top-0 z-40 backdrop-blur-md transition-all duration-300 min-h-app-header pt-safe bg-black/80 border-b',
      scrolled ? 'bg-black/95 border-[#ef4444]/20' : 'border-[#2f3336]'
    )}>
      <div className="flex items-center justify-between px-3 sm:px-4 h-app-header">

        {/* Left — menu (mobile/tablet only) + logo and branding (all screen sizes) */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onMenuClick}
            aria-label="Open menu"
            className="p-2 rounded-full hover:bg-white/10 transition-colors md:hidden min-h-touch min-w-touch flex items-center justify-center -ml-1"
          >
            <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>

          {/* Branding Logo & Title - Visible on all viewports */}
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full overflow-hidden bg-[#ef4444] shrink-0">
              <img src="/logo.jpg" alt="Arena" className="w-full h-full object-cover" />
            </div>
            <span className="text-white font-black text-base sm:text-lg tracking-tight">Arena</span>
          </div>
        </div>

        {/* Right — bells */}
        <div className="flex items-center gap-1">
          {isAdmin && (
            <button
              onClick={() => navigate('/admin')}
              aria-label="Admin dashboard"
              className="p-2 rounded-full hover:bg-white/10 transition-colors text-[#ef4444] min-h-touch min-w-touch flex items-center justify-center"
            >
              <Shield className="w-5 h-5" />
            </button>
          )}
          <button
            onClick={() => navigate('/messages')}
            aria-label={unreadMessages > 0 ? `Messages (${unreadMessages} unread)` : 'Messages'}
            className="relative p-2 rounded-full hover:bg-white/10 transition-colors text-white min-h-touch min-w-touch flex items-center justify-center"
          >
            <Mail className="w-5 h-5" />
            {unreadMessages > 0 && (
              <span className="absolute top-0 right-0 min-w-[16px] h-4 px-1 bg-[#ef4444] text-white text-[10px] font-bold rounded-full flex items-center justify-center">{badge(unreadMessages)}</span>
            )}
          </button>
          <button
            onClick={() => navigate('/notifications')}
            aria-label={unreadNotifications > 0 ? `Notifications (${unreadNotifications} unread)` : 'Notifications'}
            className="relative p-2 rounded-full hover:bg-white/10 transition-colors text-white min-h-touch min-w-touch flex items-center justify-center"
          >
            <Bell className="w-5 h-5" />
            {unreadNotifications > 0 && (
              <span className="absolute top-0 right-0 min-w-[16px] h-4 px-1 bg-[#ef4444] text-white text-[10px] font-bold rounded-full flex items-center justify-center">{badge(unreadNotifications)}</span>
            )}
          </button>
        </div>

      </div>
    </header>
  );
}
