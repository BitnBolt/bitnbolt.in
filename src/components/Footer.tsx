'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { useState } from 'react';
import { companyInfo, formatCompanyAddress } from '@/lib/company';

export default function Footer() {
  const [email, setEmail] = useState('');
  const [isSubscribed, setIsSubscribed] = useState(false);

  const quickLinks = [
    { name: 'Home', href: '/' },
    { name: 'All Products', href: '/product' },
    { name: 'Custom PCB', href: '/pcb' },
    { name: 'Firmware', href: '/firmware' },
    { name: 'IoT DIY Kit', href: '/iot-board' },
    { name: 'IoT Kit Offer', href: '/iot-kit' },
    { name: 'About Us', href: '/about' },
    { name: 'Testimonials', href: '/testimonials' },
    { name: 'Contact', href: '/contact' }
  ];

  const categories = [
    { name: 'Smart Home', href: '/product' },
    { name: 'Industrial IoT', href: '/#services' },
    { name: 'Custom PCB Design', href: '/pcb' },

    { name: 'Sensors & Devices', href: '/product' },
    { name: 'Firmware & Software', href: '/firmware' },
    { name: 'Consulting Services', href: '/contact' }
  ];

  const support = [
    { name: 'Help Center', href: '/#contact' },
    { name: 'Technical Support', href: '/#contact' },
    { name: 'Installation Guide', href: '/#contact' },
    { name: 'FAQ', href: '/#contact' },
    { name: 'Warranty Info', href: '/#contact' },
    { name: 'Return Policy', href: '/#contact' }
  ];

  const [subscribeError, setSubscribeError] = useState('');
  const [subscribing, setSubscribing] = useState(false);

  const handleSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email) return;
    setSubscribing(true);
    setSubscribeError('');
    try {
      const res = await fetch('/api/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'newsletter',
          email,
          source: 'footer-newsletter',
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((data as { message?: string }).message || 'Subscription failed');
      }
      setIsSubscribed(true);
      setEmail('');
      setTimeout(() => setIsSubscribed(false), 5000);
    } catch (err) {
      setSubscribeError(err instanceof Error ? err.message : 'Subscription failed');
    } finally {
      setSubscribing(false);
    }
  };

  // Animation variants
  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: { staggerChildren: 0.1 }
    }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 20 },
    visible: {
      opacity: 1,
      y: 0,
      transition: { type: "spring" as const, stiffness: 50 }
    }
  };

  const socialLinks = [
    { name: 'Twitter', icon: 'twitter', href: '#' },
    { name: 'LinkedIn', icon: 'linkedin', href: '#' },
    { name: 'GitHub', icon: 'github', href: '#' },
    { name: 'Instagram', icon: 'instagram', href: '#' },
    { name: 'YouTube', icon: 'youtube', href: '#' }
  ];

  return (
    <footer className="bg-[#0B1C2D] text-white pt-8 sm:pt-12 pb-8 sm:pb-10 relative overflow-hidden">
      {/* Background elements removed for minimal design */}

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        {/* Newsletter Section */}
        <motion.div 
          id="newsletter"
          className="bg-[#132A46] border border-white/10 rounded-lg p-4 sm:p-8 md:p-10 mb-8 sm:mb-16 shadow-none"
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="md:mr-8">
              <h3 className="text-xl sm:text-2xl md:text-3xl font-bold mb-1.5 sm:mb-2">
                Stay Updated
              </h3>
              <p className="text-gray-400 text-sm sm:text-base leading-snug sm:leading-relaxed">
                Subscribe to our newsletter for the latest products, deals, and IoT insights.
              </p>
            </div>
            <form onSubmit={handleSubscribe} className="flex-1 flex flex-col sm:flex-row gap-2 sm:gap-3">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email"
                disabled={subscribing}
                className="flex-1 bg-white/5 backdrop-blur-sm text-white border border-white/10 rounded-md px-4 sm:px-6 py-2.5 sm:py-3 text-sm sm:text-base focus:outline-none focus:border-[#1E88E5] focus:bg-white/10 placeholder:text-gray-500 transition-colors disabled:opacity-60"
                required
              />
              <button 
                type="submit"
                disabled={subscribing}
                className="bg-[#1E88E5] hover:bg-[#1565C0] text-white font-semibold rounded-md px-5 py-2.5 sm:px-6 sm:py-3 text-sm sm:text-base transition-colors duration-300 disabled:opacity-60"
              >
                {subscribing ? 'Subscribing...' : 'Subscribe'}
              </button>
            </form>
          </div>
          {subscribeError && (
            <p className="mt-3 sm:mt-4 text-center text-red-300 bg-red-500/10 border border-red-500/20 rounded-md py-2 px-4 text-sm">
              {subscribeError}
            </p>
          )}
          {isSubscribed && (
            <motion.div 
              className="mt-3 sm:mt-4 text-center text-green-400 bg-green-500/10 border border-green-500/20 rounded-md py-2 px-4 text-sm"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3 }}
            >
              Thank you for subscribing!
            </motion.div>
          )}
        </motion.div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 sm:gap-8 lg:gap-12">
          {/* Company Info */}
          <motion.div 
            className="col-span-2 lg:col-span-1"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="mb-5 sm:mb-8">
              <Link href="/" className="inline-block">
                <h3 className="text-2xl sm:text-3xl font-bold">
                  <span className="text-blue-400">Bit</span>nBolt
                </h3>
              </Link>
              <p className="text-gray-400 mt-3 sm:mt-4 text-xs sm:text-sm leading-snug sm:leading-relaxed">
                {companyInfo.tradeName} — your trusted partner for custom IoT solutions and
                innovative products.
              </p>
              <p className="text-gray-500 mt-2 sm:mt-3 text-xs leading-relaxed">
                {formatCompanyAddress(false)}
              </p>
              <p className="text-gray-500 mt-2 text-xs">
                GSTIN: <span className="font-mono">{companyInfo.gstin}</span>
              </p>
            </div>
            
            {/* Social Links */}
            <div className="flex flex-wrap gap-2 sm:gap-3">
              {socialLinks.map((link, index) => (
                <motion.a
                  key={link.name}
                  href={link.href}
                  className="w-9 h-9 sm:w-10 sm:h-10 bg-white/5 border border-white/5 rounded-md flex items-center justify-center text-gray-400 hover:bg-[#1E88E5] hover:border-[#1E88E5] hover:text-white transition-all duration-300"
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: 0.1 * index, duration: 0.3 }}
                >
                  <span className="sr-only">{link.name}</span>
                  {renderSocialIcon(link.icon)}
                </motion.a>
              ))}
            </div>
          </motion.div>

          {/* Quick Links */}
          <motion.div
            variants={containerVariants}
            initial="hidden"
            animate="visible"
          >
            <h4 className="text-sm sm:text-lg font-semibold mb-3 sm:mb-6 text-white/90">Quick Links</h4>
            <motion.ul className="space-y-2 sm:space-y-3" variants={containerVariants}>
              {quickLinks.map((link) => (
                <motion.li key={link.name} variants={itemVariants}>
                  <Link 
                    href={link.href}
                    className="text-gray-400 hover:text-white transition-colors text-xs sm:text-sm flex items-center group"
                  >
                    <span className="w-1.5 h-1.5 bg-blue-500 rounded-full mr-2 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></span>
                    {link.name}
                  </Link>
                </motion.li>
              ))}
            </motion.ul>
          </motion.div>

          {/* Categories */}
          <motion.div
            variants={containerVariants}
            initial="hidden"
            animate="visible"
          >
            <h4 className="text-sm sm:text-lg font-semibold mb-3 sm:mb-6 text-white/90">Categories</h4>
            <motion.ul className="space-y-2 sm:space-y-3" variants={containerVariants}>
              {categories.map((category) => (
                <motion.li key={category.name} variants={itemVariants}>
                  <Link 
                    href={category.href}
                    className="text-gray-400 hover:text-white transition-colors text-xs sm:text-sm flex items-center group"
                  >
                    <span className="w-1.5 h-1.5 bg-blue-500 rounded-full mr-2 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></span>
                    {category.name}
                  </Link>
                </motion.li>
              ))}
            </motion.ul>
          </motion.div>

          {/* Support */}
          <motion.div
            className="col-span-2 lg:col-span-1"
            variants={containerVariants}
            initial="hidden"
            animate="visible"
          >
            <h4 className="text-sm sm:text-lg font-semibold mb-3 sm:mb-6 text-white/90">Support</h4>
            <motion.ul className="grid grid-cols-2 lg:grid-cols-1 gap-x-4 gap-y-2 lg:gap-y-3" variants={containerVariants}>
              {support.map((item) => (
                <motion.li key={item.name} variants={itemVariants}>
                  <Link 
                    href={item.href}
                    className="text-gray-400 hover:text-white transition-colors text-xs sm:text-sm flex items-center group"
                  >
                    <span className="w-1.5 h-1.5 bg-blue-500 rounded-full mr-2 opacity-0 group-hover:opacity-100 transition-opacity duration-300"></span>
                    {item.name}
                  </Link>
                </motion.li>
              ))}
            </motion.ul>
          </motion.div>
        </div>

        {/* Bottom Section */}
        <div className="border-t border-white/10 mt-8 sm:mt-16 pt-5 sm:pt-8">
          <div className="flex flex-col md:flex-row justify-between items-center gap-3">
            <motion.div 
              className="text-gray-400 text-xs sm:text-sm text-center md:text-left"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.8, duration: 0.5 }}
            >
              © {new Date().getFullYear()} {companyInfo.legalName}. All rights reserved.
            </motion.div>
            <motion.div 
              className="flex flex-wrap justify-center gap-x-4 sm:gap-x-6 gap-y-2"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.9, duration: 0.5 }}
            >
              <Link href="/#contact" className="text-gray-400 hover:text-white transition-colors text-xs sm:text-sm">
                Privacy Policy
              </Link>
              <Link href="/#contact" className="text-gray-400 hover:text-white transition-colors text-xs sm:text-sm">
                Terms of Service
              </Link>
              <Link href="/#contact" className="text-gray-400 hover:text-white transition-colors text-xs sm:text-sm">
                Cookie Policy
              </Link>
            </motion.div>
          </div>
        </div>
      </div>
    </footer>
  );
}

// Helper function to render social media icons
function renderSocialIcon(iconName: string) {
  switch (iconName) {
    case 'twitter':
      return (
        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
          <path d="M8.29 20.251c7.547 0 11.675-6.253 11.675-11.675 0-.178 0-.355-.012-.53A8.348 8.348 0 0022 5.92a8.19 8.19 0 01-2.357.646 4.118 4.118 0 001.804-2.27 8.224 8.224 0 01-2.605.996 4.107 4.107 0 00-6.993 3.743 11.65 11.65 0 01-8.457-4.287 4.106 4.106 0 001.27 5.477A4.072 4.072 0 012.8 9.713v.052a4.105 4.105 0 003.292 4.022 4.095 4.095 0 01-1.853.07 4.108 4.108 0 003.834 2.85A8.233 8.233 0 012 18.407a11.616 11.616 0 006.29 1.84" />
        </svg>
      );
    case 'linkedin':
      return (
        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
          <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
        </svg>
      );
    case 'github':
      return (
        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
          <path fillRule="evenodd" clipRule="evenodd" d="M12 2C6.477 2 2 6.477 2 12c0 4.42 2.87 8.17 6.84 9.5.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.87 1.52 2.34 1.07 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33.85 0 1.71.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.69.92.69 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0012 2z" />
        </svg>
      );
    case 'instagram':
      return (
        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
          <path fillRule="evenodd" clipRule="evenodd" d="M12 2c5.523 0 10 4.477 10 10s-4.477 10-10 10S2 17.523 2 12 6.477 2 12 2zm0 3.5a4.5 4.5 0 100 9 4.5 4.5 0 000-9zm5.5-1.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3z" />
        </svg>
      );
    case 'youtube':
      return (
        <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
          <path d="M23.495 6.205a3.007 3.007 0 00-2.088-2.088c-1.87-.501-9.396-.501-9.396-.501s-7.507-.01-9.396.501A3.007 3.007 0 00.527 6.205a31.247 31.247 0 00-.522 5.805 31.247 31.247 0 00.522 5.783 3.007 3.007 0 002.088 2.088c1.868.502 9.396.502 9.396.502s7.506 0 9.396-.502a3.007 3.007 0 002.088-2.088 31.247 31.247 0 00.5-5.783 31.247 31.247 0 00-.5-5.805zM9.609 15.601V8.408l6.264 3.602z" />
        </svg>
      );
    default:
      return null;
  }
}