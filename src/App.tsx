import React, { useState, useCallback, useMemo, useRef } from 'react';
import * as bip39 from 'bip39';
import { derivePath } from 'ed25519-hd-key';
import { Keypair } from '@solana/web3.js';
import { HDNode } from '@ethersproject/hdnode';
import { Wallet } from '@ethersproject/wallet';
import nacl from 'tweetnacl';
import { 
  Copy, Eye, EyeOff, Wallet2, RefreshCw, AlertCircle, CheckCircle, 
  Download, Trash2, Edit3, Shield, Lock, X, Plus
} from 'lucide-react';

// Types
interface WalletData {
  address: string;
  privateKey: string;
  derivationPath: string;
  index: number;
  name: string;
  createdAt: string;
}

interface WalletState {
  solana: WalletData[];
  ethereum: WalletData[];
}

// Constants
const DERIVATION_PATHS = {
  SOLANA: "m/44'/501'",
  ETHEREUM: "m/44'/60'"
} as const;

const CHAIN_COLORS = {
  solana: 'from-purple-500 to-pink-500',
  ethereum: 'from-blue-500 to-cyan-500'
} as const;

// Utility functions
const copyToClipboard = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
};

const getErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  return 'An unknown error occurred';
};

const formatAddress = (address: string, startChars = 6, endChars = 4): string => {
  if (address.length <= startChars + endChars) return address;
  return `${address.slice(0, startChars)}...${address.slice(-endChars)}`;
};

const generateWalletName = (chainType: 'solana' | 'ethereum', index: number): string => {
  const chainName = chainType === 'solana' ? 'Solana' : 'Ethereum';
  return `${chainName} Wallet ${index + 1}`;
};

const downloadJSON = (data: any, filename: string) => {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
};

// Components
const CopyButton: React.FC<{ text: string; label?: string; size?: 'sm' | 'md' }> = ({ 
  text, 
  label, 
  size = 'sm' 
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const success = await copyToClipboard(text);
    if (success) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const sizeClasses = size === 'sm' ? 'px-2 py-1 text-xs' : 'px-3 py-1.5 text-sm';
  const iconSize = size === 'sm' ? 'w-3 h-3' : 'w-4 h-4';

  return (
    <button
      onClick={handleCopy}
      className={`inline-flex items-center gap-1 ${sizeClasses} bg-gray-700 hover:bg-gray-600 rounded transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500`}
      title={label || "Copy to clipboard"}
      aria-label={`Copy ${label || 'text'} to clipboard`}
    >
      {copied ? (
        <>
          <CheckCircle className={`${iconSize} text-green-400`} />
          <span className="text-green-400">Copied!</span>
        </>
      ) : (
        <>
          <Copy className={iconSize} />
          <span>{label || "Copy"}</span>
        </>
      )}
    </button>
  );
};

const ConfirmDialog: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmText?: string;
  danger?: boolean;
}> = ({ isOpen, onClose, onConfirm, title, message, confirmText = 'Confirm', danger = false }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="bg-gray-800 rounded-xl p-6 mx-4 max-w-md w-full border border-gray-700 shadow-2xl">
        <div className="flex justify-between items-start mb-4">
          <h3 className="text-lg font-semibold text-white">{title}</h3>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-white transition-colors"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <p className="text-gray-300 mb-6">{message}</p>
        <div className="flex gap-3 justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-gray-700 hover:bg-gray-600 text-white rounded-lg transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => {
              onConfirm();
              onClose();
            }}
            className={`px-4 py-2 rounded-lg transition-colors ${
              danger 
                ? 'bg-red-600 hover:bg-red-700 text-white' 
                : 'bg-blue-600 hover:bg-blue-700 text-white'
            }`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};

const WalletCard: React.FC<{
  wallet: WalletData;
  chainType: 'solana' | 'ethereum';
  onRemove: () => void;
  onRename: (newName: string) => void;
}> = ({ wallet, chainType, onRemove, onRename }) => {
  const [showPrivateKey, setShowPrivateKey] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(wallet.name);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleRename = () => {
    if (editName.trim() && editName !== wallet.name) {
      onRename(editName.trim());
    }
    setIsEditing(false);
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      handleRename();
    } else if (e.key === 'Escape') {
      setEditName(wallet.name);
      setIsEditing(false);
    }
  };

  const chainGradient = CHAIN_COLORS[chainType];

  return (
    <>
      <div className="bg-gray-800 rounded-xl p-5 border border-gray-700 hover:border-gray-600 transition-all duration-200 hover:shadow-lg group">
        <div className="flex justify-between items-start mb-4">
          <div className="flex items-center gap-3 flex-1">
            <div className={`p-2 rounded-lg bg-gradient-to-r ${chainGradient}`}>
              <Wallet2 className="w-4 h-4 text-white" />
            </div>
            <div className="flex-1">
              {isEditing ? (
                <input
                  ref={inputRef}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  onBlur={handleRename}
                  onKeyDown={handleKeyPress}
                  className="bg-gray-700 text-white text-sm font-medium px-2 py-1 rounded border border-gray-600 focus:border-blue-500 focus:outline-none w-full"
                  autoFocus
                />
              ) : (
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-gray-300">{wallet.name}</span>
                  <button
                    onClick={() => {
                      setIsEditing(true);
                      setEditName(wallet.name);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-1 hover:bg-gray-700 rounded transition-all"
                    title="Rename wallet"
                  >
                    <Edit3 className="w-3 h-3 text-gray-400" />
                  </button>
                </div>
              )}
              <p className="text-xs text-gray-500">Created: {new Date(wallet.createdAt).toLocaleDateString()}</p>
            </div>
          </div>
          <button
            onClick={() => setShowDeleteConfirm(true)}
            className="opacity-0 group-hover:opacity-100 p-1.5 hover:bg-red-500/20 text-red-400 hover:text-red-300 rounded-lg transition-all"
            title="Delete wallet"
            aria-label="Delete wallet"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="text-xs text-gray-400 block mb-2 font-medium">Address</label>
            <div className="bg-gray-900 rounded-lg p-3 border border-gray-700">
              <div className="flex items-center justify-between gap-2">
                <code className="text-sm text-green-400 font-mono break-all">
                  {formatAddress(wallet.address)}
                </code>
                <CopyButton text={wallet.address} label="Copy" />
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs text-gray-400 block mb-2 font-medium flex items-center gap-1">
              <Lock className="w-3 h-3" />
              Private Key
            </label>
            <div className="bg-gray-900 rounded-lg p-3 border border-gray-700">
              <div className="flex items-center justify-between gap-2">
                {showPrivateKey ? (
                  <code className="text-xs text-red-400 font-mono break-all flex-1 leading-relaxed">
                    {wallet.privateKey}
                  </code>
                ) : (
                  <code className="text-xs text-gray-500 font-mono flex-1">
                    ••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••••
                  </code>
                )}
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setShowPrivateKey(!showPrivateKey)}
                    className="p-1.5 hover:bg-gray-700 rounded-lg transition-colors"
                    title={showPrivateKey ? "Hide private key" : "Show private key"}
                  >
                    {showPrivateKey ? (
                      <EyeOff className="w-4 h-4 text-gray-400" />
                    ) : (
                      <Eye className="w-4 h-4 text-gray-400" />
                    )}
                  </button>
                  {showPrivateKey && <CopyButton text={wallet.privateKey} label="Copy" />}
                </div>
              </div>
            </div>
          </div>

          <div>
            <label className="text-xs text-gray-400 block mb-2 font-medium">Derivation Path</label>
            <div className="bg-gray-900 rounded-lg p-3 border border-gray-700">
              <code className="text-xs text-gray-400 font-mono">{wallet.derivationPath}</code>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={showDeleteConfirm}
        onClose={() => setShowDeleteConfirm(false)}
        onConfirm={onRemove}
        title="Delete Wallet"
        message={`Are you sure you want to delete "${wallet.name}"? This action cannot be undone. Make sure you have backed up your private key.`}
        confirmText="Delete"
        danger
      />
    </>
  );
};

// Main App Component
export default function HDWalletManager() {
  const [mnemonic, setMnemonic] = useState<string>('');
  const [customMnemonic, setCustomMnemonic] = useState<string>('');
  const [wallets, setWallets] = useState<WalletState>({ solana: [], ethereum: [] });
  const [showMnemonic, setShowMnemonic] = useState(false);
  const [error, setError] = useState<string>('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);

  const isValidMnemonic = useMemo(() => {
    return mnemonic ? bip39.validateMnemonic(mnemonic) : false;
  }, [mnemonic]);

  const totalWallets = wallets.solana.length + wallets.ethereum.length;

  const generateNewMnemonic = useCallback(async () => {
    setIsGenerating(true);
    setError('');
    
    try {
      // Add slight delay to show loading state
      await new Promise(resolve => setTimeout(resolve, 300));
      
      const newMnemonic = bip39.generateMnemonic(256); // 24-word phrase for better security
      setMnemonic(newMnemonic);
      setCustomMnemonic(newMnemonic);
      setWallets({ solana: [], ethereum: [] });
    } catch (err) {
      console.error('Error generating mnemonic:', err);
      setError(`Failed to generate seed phrase: ${getErrorMessage(err)}`);
    } finally {
      setIsGenerating(false);
    }
  }, []);

  const importMnemonic = useCallback(() => {
    const trimmedMnemonic = customMnemonic.trim().toLowerCase();
    
    if (!trimmedMnemonic) {
      setError('Please enter a seed phrase');
      return;
    }

    // Validate word count
    const words = trimmedMnemonic.split(/\s+/);
    if (![12, 15, 18, 21, 24].includes(words.length)) {
      setError('Seed phrase must be 12, 15, 18, 21, or 24 words');
      return;
    }

    if (!bip39.validateMnemonic(trimmedMnemonic)) {
      setError('Invalid seed phrase. Please check your words and try again.');
      return;
    }

    setError('');
    setMnemonic(trimmedMnemonic);
    setWallets({ solana: [], ethereum: [] });
  }, [customMnemonic]);

  const generateSolanaWallet = useCallback(() => {
    if (!mnemonic) return;

    try {
      const seed = bip39.mnemonicToSeedSync(mnemonic);
      const currentIndex = wallets.solana.length;
      const derivationPath = `${DERIVATION_PATHS.SOLANA}/${currentIndex}'/0'`;
      
      const derivedSeed = derivePath(derivationPath, seed.toString("hex")).key;
      const keypair = nacl.sign.keyPair.fromSeed(derivedSeed);
      const solanaKeypair = Keypair.fromSecretKey(keypair.secretKey);
      
      const newWallet: WalletData = {
        address: solanaKeypair.publicKey.toBase58(),
        privateKey: Buffer.from(keypair.secretKey).toString('hex'),
        derivationPath,
        index: currentIndex,
        name: generateWalletName('solana', currentIndex),
        createdAt: new Date().toISOString()
      };

      setWallets(prev => ({
        ...prev,
        solana: [...prev.solana, newWallet]
      }));
      setError('');
    } catch (err) {
      console.error('Error generating Solana wallet:', err);
      setError(`Failed to generate Solana wallet: ${getErrorMessage(err)}`);
    }
  }, [mnemonic, wallets.solana.length]);

  const generateEthereumWallet = useCallback(() => {
    if (!mnemonic) return;

    try {
      const seed = bip39.mnemonicToSeedSync(mnemonic);
      const hdNode = HDNode.fromSeed(seed);
      const currentIndex = wallets.ethereum.length;
      const derivationPath = `${DERIVATION_PATHS.ETHEREUM}/${currentIndex}`;
      
      const child = hdNode.derivePath(derivationPath);
      const wallet = new Wallet(child.privateKey);
      
      const newWallet: WalletData = {
        address: wallet.address,
        privateKey: child.privateKey,
        derivationPath,
        index: currentIndex,
        name: generateWalletName('ethereum', currentIndex),
        createdAt: new Date().toISOString()
      };

      setWallets(prev => ({
        ...prev,
        ethereum: [...prev.ethereum, newWallet]
      }));
      setError('');
    } catch (err) {
      console.error('Error generating Ethereum wallet:', err);
      setError(`Failed to generate Ethereum wallet: ${getErrorMessage(err)}`);
    }
  }, [mnemonic, wallets.ethereum.length]);

  const removeWallet = useCallback((chain: 'solana' | 'ethereum', index: number) => {
    setWallets(prev => ({
      ...prev,
      [chain]: prev[chain].filter((_, i) => i !== index)
    }));
  }, []);

  const renameWallet = useCallback((chain: 'solana' | 'ethereum', index: number, newName: string) => {
    setWallets(prev => ({
      ...prev,
      [chain]: prev[chain].map((wallet, i) => 
        i === index ? { ...wallet, name: newName } : wallet
      )
    }));
  }, []);

  const exportWallets = useCallback(() => {
    const exportData = {
      mnemonic: showMnemonic ? mnemonic : '[HIDDEN]',
      wallets,
      exportedAt: new Date().toISOString(),
      warning: 'This file contains sensitive private key information. Keep it secure and never share it.'
    };
    downloadJSON(exportData, `wallets-${new Date().toISOString().split('T')[0]}.json`);
  }, [mnemonic, wallets, showMnemonic]);

  const clearAllData = useCallback(() => {
    setMnemonic('');
    setCustomMnemonic('');
    setWallets({ solana: [], ethereum: [] });
    setError('');
    setShowMnemonic(false);
  }, []);

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-900 to-gray-800 text-white">
      <div className="max-w-7xl mx-auto px-4 py-8">
        {/* Header */}
        <div className="text-center mb-12">
          <div className="inline-flex items-center gap-3 mb-4">
            <div className="p-3 bg-gradient-to-r from-blue-500 to-purple-600 rounded-2xl">
              <Shield className="w-8 h-8 text-white" />
            </div>
            <h1 className="text-5xl font-bold bg-gradient-to-r from-blue-400 via-purple-500 to-pink-500 bg-clip-text text-transparent">
              HD Wallet Manager
            </h1>
          </div>
          <p className="text-gray-400 text-lg">
            Secure multi-chain HD wallet generation for Solana and Ethereum
          </p>
          {totalWallets > 0 && (
            <p className="text-sm text-gray-500 mt-2">
              Managing {totalWallets} wallet{totalWallets === 1 ? '' : 's'} across {Object.values(wallets).filter(chain => chain.length > 0).length} chain{Object.values(wallets).filter(chain => chain.length > 0).length === 1 ? '' : 's'}
            </p>
          )}
        </div>

        {/* Mnemonic Section */}
        <div className="bg-gray-800/50 backdrop-blur rounded-2xl p-8 mb-8 border border-gray-700/50 shadow-2xl">
          <h2 className="text-2xl font-bold mb-6 flex items-center gap-3">
            <RefreshCw className="w-6 h-6" />
            Seed Phrase Management
          </h2>

          {!mnemonic ? (
            <div className="space-y-6">
              <div>
                <label className="block text-sm text-gray-400 mb-3 font-medium">
                  Generate a new 24-word seed phrase or import existing one
                </label>
                <button
                  onClick={generateNewMnemonic}
                  disabled={isGenerating}
                  className="inline-flex items-center gap-3 px-6 py-3 bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed font-medium shadow-lg hover:shadow-xl"
                >
                  {isGenerating ? (
                    <>
                      <RefreshCw className="w-5 h-5 animate-spin" />
                      Generating secure seed phrase...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-5 h-5" />
                      Generate New Seed Phrase
                    </>
                  )}
                </button>
              </div>

              <div className="border-t border-gray-700 pt-6">
                <label className="block text-sm text-gray-400 mb-3 font-medium">
                  Import existing seed phrase
                </label>
                <textarea
                  value={customMnemonic}
                  onChange={(e) => setCustomMnemonic(e.target.value)}
                  placeholder="Enter your 12, 15, 18, 21, or 24 word seed phrase..."
                  className="w-full px-4 py-3 bg-gray-900 border border-gray-600 rounded-xl focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-500/20 transition-all resize-none"
                  rows={3}
                />
                <button
                  onClick={importMnemonic}
                  className="mt-3 inline-flex items-center gap-2 px-6 py-3 bg-gradient-to-r from-purple-600 to-purple-700 hover:from-purple-700 hover:to-purple-800 rounded-xl transition-all font-medium shadow-lg hover:shadow-xl"
                >
                  <Download className="w-5 h-5" />
                  Import Seed Phrase
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="flex items-center justify-between">
                <span className="text-sm text-gray-400 font-medium">Your seed phrase</span>
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setShowMnemonic(!showMnemonic)}
                    className="inline-flex items-center gap-2 px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors font-medium"
                  >
                    {showMnemonic ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    {showMnemonic ? 'Hide' : 'Show'}
                  </button>
                  {showMnemonic && <CopyButton text={mnemonic} size="md" />}
                  <button
                    onClick={exportWallets}
                    className="inline-flex items-center gap-2 px-3 py-1.5 text-sm bg-green-600 hover:bg-green-700 rounded-lg transition-colors font-medium"
                    title="Export all wallet data"
                  >
                    <Download className="w-4 h-4" />
                    Export
                  </button>
                </div>
              </div>
              
              <div className="p-6 bg-gray-900 rounded-xl border border-gray-700">
                {showMnemonic ? (
                  <p className="font-mono text-sm leading-relaxed text-gray-300 select-all">
                    {mnemonic}
                  </p>
                ) : (
                  <p className="font-mono text-sm text-gray-500 select-none">
                    •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• •••• ••••
                  </p>
                )}
              </div>

              <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-xl p-4">
                <div className="flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-yellow-500 flex-shrink-0 mt-0.5" />
                  <div className="space-y-2">
                    <p className="text-sm text-yellow-300 font-medium">Security Warning</p>
                    <p className="text-xs text-yellow-200/90">
                      Never share your seed phrase with anyone. Anyone with access to it can steal all your funds. 
                      Store it securely offline, preferably written down and kept in multiple safe locations.
                    </p>
                  </div>
                </div>
              </div>

              <button
                onClick={() => setShowClearConfirm(true)}
                className="text-sm text-red-400 hover:text-red-300 transition-colors font-medium"
              >
                Clear all data and start over
              </button>
            </div>
          )}

          {error && (
            <div className="mt-6 p-4 bg-red-500/10 border border-red-500/30 rounded-xl">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-5 h-5 text-red-400 flex-shrink-0" />
                <p className="text-sm text-red-300">{error}</p>
              </div>
            </div>
          )}
        </div>

        {/* Wallets Section */}
        {mnemonic && isValidMnemonic && (
          <div className="grid lg:grid-cols-2 gap-8">
            {/* Solana Wallets */}
            <div className="bg-gray-800/50 backdrop-blur rounded-2xl p-6 border border-gray-700/50 shadow-xl">
              <div className="flex justify-between items-center mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-gradient-to-r from-purple-500 to-pink-500 rounded-lg">
                    <Wallet2 className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold">Solana Wallets</h3>
                    <p className="text-xs text-gray-400">{wallets.solana.length} wallet{wallets.solana.length === 1 ? '' : 's'}</p>
                  </div>
                </div>
                <button
                  onClick={generateSolanaWallet}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 rounded-xl transition-all text-sm font-medium shadow-lg hover:shadow-xl"
                >
                  <Plus className="w-4 h-4" />
                  Add Wallet
                </button>
              </div>

              <div className="space-y-4">
                {wallets.solana.length === 0 ? (
                  <div className="text-center py-12 border-2 border-dashed border-gray-700 rounded-xl">
                    <Wallet2 className="w-12 h-12 text-gray-600 mx-auto mb-3" />
                    <p className="text-gray-500 font-medium">No Solana wallets yet</p>
                    <p className="text-xs text-gray-600 mt-1">Click "Add Wallet" to create your first one</p>
                  </div>
                ) : (
                  wallets.solana.map((wallet, index) => (
                    <WalletCard
                      key={wallet.address}
                      wallet={wallet}
                      chainType="solana"
                      onRemove={() => removeWallet('solana', index)}
                      onRename={(newName) => renameWallet('solana', index, newName)}
                    />
                  ))
                )}
              </div>
            </div>

            {/* Ethereum Wallets */}
            <div className="bg-gray-800/50 backdrop-blur rounded-2xl p-6 border border-gray-700/50 shadow-xl">
              <div className="flex justify-between items-center mb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-gradient-to-r from-blue-500 to-cyan-500 rounded-lg">
                    <Wallet2 className="w-5 h-5 text-white" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold">Ethereum Wallets</h3>
                    <p className="text-xs text-gray-400">{wallets.ethereum.length} wallet{wallets.ethereum.length === 1 ? '' : 's'}</p>
                  </div>
                </div>
                <button
                  onClick={generateEthereumWallet}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-gradient-to-r from-blue-600 to-cyan-600 hover:from-blue-700 hover:to-cyan-700 rounded-xl transition-all text-sm font-medium shadow-lg hover:shadow-xl"
                >
                  <Plus className="w-4 h-4" />
                  Add Wallet
                </button>
              </div>

              <div className="space-y-4">
                {wallets.ethereum.length === 0 ? (
                  <div className="text-center py-12 border-2 border-dashed border-gray-700 rounded-xl">
                    <Wallet2 className="w-12 h-12 text-gray-600 mx-auto mb-3" />
                    <p className="text-gray-500 font-medium">No Ethereum wallets yet</p>
                    <p className="text-xs text-gray-600 mt-1">Click "Add Wallet" to create your first one</p>
                  </div>
                ) : (
                  wallets.ethereum.map((wallet, index) => (
                    <WalletCard
                      key={wallet.address}
                      wallet={wallet}
                      chainType="ethereum"
                      onRemove={() => removeWallet('ethereum', index)}
                      onRename={(newName) => renameWallet('ethereum', index, newName)}
                    />
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        <ConfirmDialog
          isOpen={showClearConfirm}
          onClose={() => setShowClearConfirm(false)}
          onConfirm={clearAllData}
          title="Clear All Data"
          message="This will permanently delete your seed phrase and all generated wallets from this browser. Make sure you have securely backed up any important private keys before proceeding."
          confirmText="Clear Everything"
          danger
        />
      </div>
    </div>
  );
}