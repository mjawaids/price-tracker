import React from 'react';
import { ShoppingCart } from 'lucide-react';
import { supportUrl } from '../lib/links';
import { isPlayBuild } from '../lib/playBuild';

const PageFooter: React.FC = () => {
  // The Play app has no links that lead to a checkout.
  const play = isPlayBuild();
  return (
    <footer className="bg-black/40 backdrop-blur-sm text-white py-12 mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col md:flex-row justify-between items-center mb-8">
          <div className="flex items-center mb-4 md:mb-0">
            <div className="h-8 w-8 bg-gradient-to-r from-blue-500 to-purple-600 rounded-lg flex items-center justify-center">
              <ShoppingCart className="h-5 w-5 text-white" />
            </div>
            <span className="ml-2 text-xl font-bold">SpendLess</span>
          </div>
          <div className="text-white/60 text-sm">
            © {new Date().getFullYear()} SpendLess. All rights reserved.
          </div>
        </div>
        
        {/* Credits Section */}
        <div className="border-t border-white/20 pt-8">
          <div className="text-center">
            <p className="text-white/60 text-sm mb-2">
              Made with <span className="text-red-500 animate-pulse">❤️</span> by{' '}
              {play ? (
                'Jawaid'
              ) : (
                <a
                  href="https://jawaid.dev/?utm_source=spendless&utm_medium=referral&utm_campaign=footer_credit"
                  target="_blank"
                  rel="noopener"
                  className="text-white/80 hover:text-white font-medium transition-colors duration-200 hover:underline"
                >
                  Jawaid
                </a>
              )}{' '}
              &mdash; Powered by 🚀{' '}
              {play ? (
                'Ibexoft'
              ) : (
                <a
                  href="https://ibexoft.com/?utm_source=spendless&utm_medium=referral&utm_campaign=footer_credit"
                  target="_blank"
                  rel="noopener"
                  className="text-white/80 hover:text-white font-medium transition-colors duration-200 hover:underline"
                >
                  Ibexoft
                </a>
              )}
            </p>
            <p className="text-white/50 text-xs">
              Crafted with passion for smart shoppers everywhere
            </p>
          </div>
        </div>

        {/* Legal & Info Links */}
        <div className="mt-8 border-t border-white/10 pt-6">
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-3 text-sm">
            {!play && <a href="/pricing" className="text-white/70 hover:text-white hover:underline">Pricing</a>}
            <a href="/privacy" className="text-white/70 hover:text-white hover:underline">Privacy Policy</a>
            {!play && <a href="/refund" className="text-white/70 hover:text-white hover:underline">Refund Policy</a>}
            <a href="/terms" className="text-white/70 hover:text-white hover:underline">Terms & Conditions</a>
            <a href={supportUrl('site_footer')} target="_blank" rel="noopener" className="text-white/70 hover:text-white hover:underline">Support</a>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default PageFooter;