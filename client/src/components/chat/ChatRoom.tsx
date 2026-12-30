import { useState, useEffect, useRef, useCallback, useMemo, memo } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { chatService, type MessageAttachment } from '../../lib/chatService';
import { type ChatMessage, type ChatRoom as RoomType } from '../../lib/chatService';
import { useAuth } from '../../contexts/AuthContext';
import { authorizedFetch } from '../../lib/authFetch';
import { uploadImageToR2, createImagePreview, revokeImagePreview } from '../../lib/r2Upload';
import { uploadFileToR2, VoiceRecorder, compressImageFile, compressVideoFile, trimVideoFile, formatFileSize, formatDuration, getFileIcon } from '../../lib/r2FileUpload';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { Card } from '../ui/card';
import { Badge } from '../ui/badge';
import { Avatar, AvatarImage, AvatarFallback } from '../ui/avatar';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../ui/dialog';
import { Label } from '../ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Lock, MoreVertical, Trash2, SmilePlus, Pencil, Check, X, ArrowUp, ArrowDown, Settings, Paperclip, Mic, FileText, File, XCircle, Pause, Download, UserPlus, Search, Loader2, ArrowLeft, Users, Eye, EyeOff, Reply } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '../ui/popover';
import { ModeToggle } from '../mvpblocks/mode-toggle';
import { usersAPI } from '../../lib/api';
import { doc, onSnapshot } from 'firebase/firestore';
import { firestoreDb } from '../../lib/firebaseFirestore';
import { resolveAvatarUrl } from '../../lib/avatar';
import { modernConfirm } from '../../lib/modernDialog';

// Emoji list constant (moved outside component for performance)
const EMOJI_LIST = [
  '😀', '😃', '😄', '😁', '😅', '😂', '🤣', '😊', '😇', '🙂',
  '🙃', '😉', '😌', '😍', '🥰', '😘', '😗', '😙', '😚', '😋',
  '😛', '😝', '😜', '🤪', '🤨', '🧐', '🤓', '😎', '🤩', '🥳',
  '😏', '😒', '😞', '😔', '😟', '😕', '🙁', '☹️', '😣', '😖',
  '😫', '😩', '🥺', '😢', '😭', '😤', '😠', '😡', '🤬', '🤯',
  '😳', '🥵', '🥶', '😱', '😨', '😰', '😥', '😓', '🤗', '🤔',
  '👍', '👎', '👌', '✌️', '🤞', '🤟', '🤘', '🤙', '👏', '🙌',
  '👐', '🤲', '🙏', '✍️', '💪', '🦾', '🦵', '🦿', '🦶', '👂',
  '👀', '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎',
  '💔', '❤️‍🔥', '❤️‍🩹', '💕', '💞', '💓', '💗', '💖', '💘', '💝',
  '🎉', '🎊', '🎈', '🎁', '🏆', '🥇', '🥈', '🥉', '⭐', '🌟',
  '✨', '💫', '🔥', '💯', '✅', '❌', '⚠️', '🚀', '⚡', '💥'
];

// Helper functions (moved outside component for performance)
const rgbToHsl = (r: number, g: number, b: number): [number, number, number] => {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0, l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
      case g: h = ((b - r) / d + 2) / 6; break;
      case b: h = ((r - g) / d + 4) / 6; break;
    }
  }
  return [h * 360, s * 100, l * 100];
};

const hslToRgb = (h: number, s: number, l: number): [number, number, number] => {
  h /= 360; s /= 100; l /= 100;
  let r, g, b;

  if (s === 0) {
    r = g = b = l;
  } else {
    const hue2rgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1/6) return p + (q - p) * 6 * t;
      if (t < 1/2) return q;
      if (t < 2/3) return p + (q - p) * (2/3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue2rgb(p, q, h + 1/3);
    g = hue2rgb(p, q, h);
    b = hue2rgb(p, q, h - 1/3);
  }
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
};

const formatTime = (timestamp: number): string => {
  const date = new Date(timestamp);
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
};

const isEmojiOnly = (text: string): boolean => {
  const emojiRegex = /^[\p{Emoji}\s]+$/u;
  return emojiRegex.test(text.trim());
};

const isGeneralCommunityRoom = (room: RoomType | null): boolean => {
  return typeof room?.name === 'string' && room.name.trim().toLowerCase() === 'general community chat';
};

const normalizeParticipantIds = (rawParticipants: unknown): string[] => {
  if (Array.isArray(rawParticipants)) {
    return rawParticipants
      .map((id) => String(id || '').trim())
      .filter((id) => id.length > 0);
  }

  if (!rawParticipants || typeof rawParticipants !== 'object') {
    return [];
  }

  return Object.entries(rawParticipants as Record<string, unknown>)
    .map(([key, value]) => {
      if (typeof value === 'string') return value.trim();
      if (value === true) return key.trim();
      if (value && typeof value === 'object') {
        const candidate = value as { id?: unknown; uid?: unknown; userId?: unknown };
        return String(candidate.id || candidate.uid || candidate.userId || key || '').trim();
      }
      return '';
    })
    .filter((id) => id.length > 0);
};

const estimateMessageRowHeight = (message: ChatMessage): number => {
  const baseHeight = 78;
  const textLength = message.text?.length ?? 0;
  const textRows = Math.min(7, Math.ceil(textLength / 42));
  const textHeight = textRows * 18;
  const replyHeight = message.replyTo ? 46 : 0;

  const attachmentHeight = message.attachment
    ? message.attachment.type === 'image' || message.attachment.type === 'video'
      ? 200
      : message.attachment.type === 'voice' || message.attachment.type === 'audio'
        ? 72
        : 64
    : 0;

  return baseHeight + textHeight + attachmentHeight + replyHeight;
};

type JoinRequestUser = {
  id: string;
  displayName?: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  email?: string;
  avatar?: string;
  avatarUrl?: string;
  photoURL?: string;
  profileImage?: string;
  profilePicture?: string;
  imageUrl?: string;
};

type CommunityMember = {
  id: string;
  displayName: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  email?: string;
  avatar?: string;
  avatarUrl?: string;
  photoURL?: string;
  profileImage?: string;
  profilePicture?: string;
  imageUrl?: string;
  role: 'Owner' | 'Member';
};

const PENDING_PRIVATE_JOIN_ROOMS_KEY = 'abjee:pending-private-join-rooms';

const ChatRoom = () => {
  const params = useParams();
  const roomId = params.roomId as string;
  const searchParams = useSearchParams();
  const router = useRouter();
  const { user, userProfile } = useAuth();
  const [room, setRoom] = useState<RoomType | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [userAvatarMap, setUserAvatarMap] = useState<Record<string, string>>({});
  const [typingUsers, setTypingUsers] = useState<any[]>([]);
  const [newMessage, setNewMessage] = useState('');
  const [replyingToMessage, setReplyingToMessage] = useState<ChatMessage | null>(null);
  const [mentionStartIndex, setMentionStartIndex] = useState<number | null>(null);
  const [mentionQuery, setMentionQuery] = useState('');
  const [selectedMentionIndex, setSelectedMentionIndex] = useState(0);
  const [swipingMessageId, setSwipingMessageId] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(true);
  const [loading, setLoading] = useState(true);
  const [showPasswordDialog, setShowPasswordDialog] = useState(false);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [joiningRoom, setJoiningRoom] = useState(false);
  const [showJoinRequestDialog, setShowJoinRequestDialog] = useState(false);
  const [joinRequestPending, setJoinRequestPending] = useState(false);
  const [requestingJoin, setRequestingJoin] = useState(false);
  const [joinApprovalSyncKey, setJoinApprovalSyncKey] = useState(0);
  const [joinRequestError, setJoinRequestError] = useState('');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [messageToDelete, setMessageToDelete] = useState<ChatMessage | null>(null);
  const [emojiPickerOpen, setEmojiPickerOpen] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [imageColors, setImageColors] = useState<{primary: string; secondary: string; accent: string} | null>(null);
  const [isDarkBackground, setIsDarkBackground] = useState(false);
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [uploadingBackground, setUploadingBackground] = useState(false);
  const [uploadingIcon, setUploadingIcon] = useState(false);
  const [backgroundPreview, setBackgroundPreview] = useState<string | null>(null);
  const [iconPreview, setIconPreview] = useState<string | null>(null);
  const [backgroundImageTab, setBackgroundImageTab] = useState<'upload' | 'history'>('upload');
  const [iconImageTab, setIconImageTab] = useState<'upload' | 'history'>('upload');
  const [selectedRoomVisibility, setSelectedRoomVisibility] = useState<'exposed' | 'private'>('private');
  const [selectedRoomName, setSelectedRoomName] = useState('');
  const [selectedRoomDescription, setSelectedRoomDescription] = useState('');
  const [selectedBackgroundImage, setSelectedBackgroundImage] = useState<any>(null);
  const [selectedIconImage, setSelectedIconImage] = useState<any>(null);
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachmentPreview, setAttachmentPreview] = useState<string | null>(null);
  const [videoSizeComparison, setVideoSizeComparison] = useState<{ originalBytes: number; processedBytes: number } | null>(null);
  const [videoTrimDialogOpen, setVideoTrimDialogOpen] = useState(false);
  const [pendingVideoFile, setPendingVideoFile] = useState<File | null>(null);
  const [pendingVideoPreviewUrl, setPendingVideoPreviewUrl] = useState<string | null>(null);
  const [pendingVideoDurationSeconds, setPendingVideoDurationSeconds] = useState(0);
  const [videoTrimStartSeconds, setVideoTrimStartSeconds] = useState(0);
  const [trimmingVideo, setTrimmingVideo] = useState(false);
  const [videoTrimProgressSeconds, setVideoTrimProgressSeconds] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [membersDialogOpen, setMembersDialogOpen] = useState(false);
  const [communityMembers, setCommunityMembers] = useState<CommunityMember[]>([]);
  const [communityMembersLoading, setCommunityMembersLoading] = useState(false);
  const [membersSearchInput, setMembersSearchInput] = useState('');
  const [communityUserIndex, setCommunityUserIndex] = useState<Record<string, any>>({});
  const [processingJoinRequestUserId, setProcessingJoinRequestUserId] = useState<string | null>(null);
  const [joinRequestUsersMap, setJoinRequestUsersMap] = useState<Record<string, JoinRequestUser>>({});
  const [voiceRecorder] = useState(() => new VoiceRecorder());
  const markPendingPrivateJoinRoom = useCallback((targetRoomId: string) => {
    if (!targetRoomId || typeof window === 'undefined') return;

    try {
      const stored = window.localStorage.getItem(PENDING_PRIVATE_JOIN_ROOMS_KEY);
      const parsed = stored ? JSON.parse(stored) : [];
      const roomIds = Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string')
        : [];

      if (!roomIds.includes(targetRoomId)) {
        roomIds.push(targetRoomId);
      }

      window.localStorage.setItem(PENDING_PRIVATE_JOIN_ROOMS_KEY, JSON.stringify(roomIds));
    } catch {
      // Local tracking is best-effort only.
    }
  }, []);

  const clearPendingPrivateJoinRoom = useCallback((targetRoomId: string) => {
    if (!targetRoomId || typeof window === 'undefined') return;

    try {
      const stored = window.localStorage.getItem(PENDING_PRIVATE_JOIN_ROOMS_KEY);
      const parsed = stored ? JSON.parse(stored) : [];
      const roomIds = Array.isArray(parsed)
        ? parsed.filter((id): id is string => typeof id === 'string')
        : [];
      const remainingRoomIds = roomIds.filter((id) => id !== targetRoomId);

      if (remainingRoomIds.length > 0) {
        window.localStorage.setItem(PENDING_PRIVATE_JOIN_ROOMS_KEY, JSON.stringify(remainingRoomIds));
      } else {
        window.localStorage.removeItem(PENDING_PRIVATE_JOIN_ROOMS_KEY);
      }
    } catch {
      // Local tracking is best-effort only.
    }
  }, []);
  const isAdminOrOwner = useMemo(() => {
    const role = typeof userProfile?.role === 'string' ? userProfile.role.toLowerCase() : '';
    return role === 'admin' || role === 'owner';
  }, [userProfile?.role]);
  const canManageCurrentCommunity = Boolean(
    user && room && ((room.isPublic && isAdminOrOwner) || (!room.isPublic && room.createdBy === user.uid))
  );
  const participantIds = useMemo(() => {
    const normalizedIds = Array.from(
      new Set(
        normalizeParticipantIds(room?.participants)
          .map((id) => String(id || '').trim())
          .filter((id) => id.length > 0),
      ),
    );

    const ownerId = String(room?.createdBy || '').trim();
    if (ownerId && !normalizedIds.includes(ownerId)) {
      normalizedIds.unshift(ownerId);
    }

    return normalizedIds;
  }, [room?.participants, room?.createdBy]);
  const hasMessageAccess = useMemo(() => {
    if (!user || !room) return false;
    if (room.isPublic || isGeneralCommunityRoom(room)) return true;

    const participants = Array.isArray(room.participants) ? room.participants : [];
    return room.createdBy === user.uid || participants.includes(user.uid);
  }, [room, user]);

  const filteredCommunityMembers = useMemo(() => {
    const normalizedQuery = membersSearchInput.trim().toLowerCase();
    const sortedMembers = [...communityMembers].sort((a, b) => {
      const nameA = a.displayName || a.username || a.email || '';
      const nameB = b.displayName || b.username || b.email || '';
      return nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
    });

    if (!normalizedQuery) return sortedMembers;

    return sortedMembers.filter((member) => {
      const searchable = [
        member.displayName,
        member.firstName,
        member.lastName,
        member.username,
        member.email,
      ]
        .map((value) => String(value || '').toLowerCase())
        .join(' ');

      return searchable.includes(normalizedQuery);
    });
  }, [communityMembers, membersSearchInput]);

  const mentionableMembers = useMemo(() => {
    const membersById = new Map<string, CommunityMember>();

    communityMembers.forEach((member) => {
      const memberId = String(member.id || '').trim();
      if (memberId) {
        membersById.set(memberId, member);
      }
    });

    messages.forEach((message) => {
      const messageUserId = String(message.userId || '').trim();
      if (!messageUserId || membersById.has(messageUserId)) return;

      const displayName = String(message.username || '').trim() || `User ${messageUserId.slice(0, 6)}`;
      const avatarUrl = userAvatarMap[messageUserId] || message.photoURL || '';

      membersById.set(messageUserId, {
        id: messageUserId,
        displayName,
        username: displayName,
        avatar: avatarUrl,
        avatarUrl,
        photoURL: avatarUrl,
        profileImage: avatarUrl,
        profilePicture: avatarUrl,
        imageUrl: avatarUrl,
        role: messageUserId === room?.createdBy ? 'Owner' : 'Member',
      });
    });

    return Array.from(membersById.values());
  }, [communityMembers, messages, room?.createdBy, userAvatarMap]);

  const mentionSuggestions = useMemo(() => {
    const normalizedQuery = mentionQuery.trim().toLowerCase();
    const sortedMembers = [...mentionableMembers].sort((a, b) => {
      if (a.id === user?.uid) return -1;
      if (b.id === user?.uid) return 1;
      return a.displayName.localeCompare(b.displayName);
    });

    if (!normalizedQuery) return sortedMembers;

    return sortedMembers
      .filter((member) => {
        const searchable = [
          member.displayName,
          member.firstName,
          member.lastName,
          member.username,
          member.email,
        ]
          .map((value) => String(value || '').toLowerCase())
          .join(' ');

        return searchable.includes(normalizedQuery);
      });
  }, [mentionQuery, mentionableMembers, user?.uid]);

  const showMentionSuggestions = mentionStartIndex !== null && mentionSuggestions.length > 0;

  // Add Members dialog state
  const [addMembersDialogOpen, setAddMembersDialogOpen] = useState(false);
  const [addMemberSearchQuery, setAddMemberSearchQuery] = useState('');
  const [addMemberAllUsers, setAddMemberAllUsers] = useState<any[]>([]);
  const [addMemberSearchResults, setAddMemberSearchResults] = useState<any[]>([]);
  const [addMemberLoading, setAddMemberLoading] = useState(false);
  const [addingMemberId, setAddingMemberId] = useState<string | null>(null);
  const [addMemberSuccess, setAddMemberSuccess] = useState<string | null>(null);
  const [invitedMemberIds, setInvitedMemberIds] = useState<Set<string>>(new Set());
  const [existingMemberIds, setExistingMemberIds] = useState<Set<string>>(new Set());
  const videoTrimPreviewRef = useRef<HTMLVideoElement>(null);
  const [messageScrollTop, setMessageScrollTop] = useState(0);
  const [messageViewportHeight, setMessageViewportHeight] = useState(0);
  const [messageDistanceFromBottom, setMessageDistanceFromBottom] = useState(0);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const messagesScrollRef = useRef<HTMLDivElement>(null);
  const messagesContentRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollToBottomFrameRef = useRef<number | null>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const messageInputTouchYRef = useRef<number | null>(null);
  const mentionListTouchYRef = useRef<number | null>(null);
  const swipeReplyRef = useRef<{
    message: ChatMessage | null;
    bubbleElement: HTMLDivElement | null;
    frameId: number | null;
    startX: number;
    startY: number;
    offset: number;
    active: boolean;
    locked: boolean;
  }>({ message: null, bubbleElement: null, frameId: null, startX: 0, startY: 0, offset: 0, active: false, locked: false });
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const typingStateRef = useRef<{ active: boolean; lastSentAt: number }>({ active: false, lastSentAt: 0 });
  const typingUsersKeyRef = useRef('');
  const backgroundInputRef = useRef<HTMLInputElement>(null);
  const iconInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recordingIntervalRef = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  // Extract colors from background image - memoized for performance
  const extractColorsFromImage = useCallback((imageUrl: string) => {
    if (!imageUrl || typeof window === 'undefined') return;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = imageUrl;

    img.onload = () => {
      try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Resize for performance
      canvas.width = 100;
      canvas.height = 100;
      ctx.drawImage(img, 0, 0, 100, 100);

      const imageData = ctx.getImageData(0, 0, 100, 100);
      const data = imageData.data;
      const colorMap: {[key: string]: number} = {};
      let brightnessTotal = 0;
      let sampledPixels = 0;

      // Sample colors
      for (let i = 0; i < data.length; i += 16) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const key = `${Math.floor(r/10)*10},${Math.floor(g/10)*10},${Math.floor(b/10)*10}`;
        colorMap[key] = (colorMap[key] || 0) + 1;
        brightnessTotal += 0.2126 * r + 0.7152 * g + 0.0722 * b;
        sampledPixels += 1;
      }

      // Get top colors
      const sortedColors = Object.entries(colorMap)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([color]) => {
          const [r, g, b] = color.split(',').map(Number);
          // Enhance saturation for better visibility
          const hsl = rgbToHsl(r, g, b);
          hsl[1] = Math.min(hsl[1] * 1.3, 100); // Increase saturation
          hsl[2] = Math.max(Math.min(hsl[2], 60), 35); // Adjust lightness for readability
          const rgb = hslToRgb(hsl[0], hsl[1], hsl[2]);
          return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
        });

      setImageColors({
        primary: sortedColors[0] || 'rgb(244, 63, 94)',
        secondary: sortedColors[1] || 'rgb(236, 72, 153)',
        accent: sortedColors[2] || 'rgb(219, 39, 119)'
      });

      const averageBrightness = sampledPixels > 0 ? brightnessTotal / sampledPixels : 255;
      setIsDarkBackground(averageBrightness < 140);
      } catch {
        // If image analysis fails, prefer light text for safer readability on image backgrounds.
        setImageColors(null);
        setIsDarkBackground(true);
      }
    };

    img.onerror = () => {
      // If image cannot be read for analysis (for example due CORS), prefer light text for readability.
      setImageColors(null);
      setIsDarkBackground(true);
    };
  }, []);

  // Extract colors when room background changes
  useEffect(() => {
    if (room?.backgroundImage?.url) {
      extractColorsFromImage(room.backgroundImage.url);
    } else {
      setImageColors(null);
      setIsDarkBackground(false);
    }
  }, [room?.backgroundImage?.url, extractColorsFromImage]);

  // Initialize staged selections when settings dialog opens
  useEffect(() => {
    if (settingsDialogOpen && room) {
      // Initialize with current room images
      setSelectedRoomName(room.name || '');
      setSelectedRoomDescription(room.description || '');
      setSelectedBackgroundImage(room.backgroundImage || null);
      setSelectedIconImage(room.iconImage || null);
      setSelectedRoomVisibility(room.visibility === 'exposed' ? 'exposed' : 'private');
    }
  }, [settingsDialogOpen, room]);

  const clearPrivateRoomNotifications = useCallback(async (roomToClearId: string) => {
    if (!roomToClearId || !user) return;

    try {
      const token = localStorage.getItem('token') || await user.getIdToken();
      if (!token) return;

      await fetch(`/api/notifications/room/${encodeURIComponent(roomToClearId)}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
    } catch {
      // Non-blocking cleanup only.
    }
  }, [user]);

  useEffect(() => {
    if (!roomId || !user) {
      router.push('/community');
      return;
    }

    const init = async () => {
      try {
        setMessages([]);
        setHasMoreMessages(true);

        // Get room details
        const roomData = await chatService.getRoom(roomId);
        if (!roomData) {
          router.push('/community');
          return;
        }
        
        setRoom(roomData);
        const generalCommunity = isGeneralCommunityRoom(roomData);
        const participants = Array.isArray(roomData.participants) ? roomData.participants : [];
        const shouldClearRoomNotifications = !roomData.isPublic && !generalCommunity;
        
        // Check if user is already a participant
        const isParticipant = participants.includes(user.uid);
        
        if (!isParticipant) {
          // Check for invite token in URL
          const inviteToken = searchParams.get('invite');
          
          if (inviteToken) {
            // Try to join with invite token
            try {
              await chatService.joinRoom(roomId, user.uid, undefined, inviteToken);
              if (shouldClearRoomNotifications) {
                await clearPrivateRoomNotifications(roomId);
              }
              // Room listener will update the state automatically
            } catch (error: any) {
              alert(error.message || 'Invalid invite link');
              router.push('/community');
              return;
            }
          } else if (roomData.isPublic || generalCommunity) {
            // For public rooms, join automatically without password
            try {
              await chatService.joinRoom(roomId, user.uid);
              // Room listener will update the state automatically
            } catch (error: any) {
              alert(error.message || 'Failed to join room');
              router.push('/community');
              return;
            }
          } else {
            // For private rooms, exposed rooms use join requests, hidden rooms are invite-only
            if (roomData.visibility === 'exposed') {
              const alreadyRequested = (roomData.joinRequests || []).includes(user.uid);
              setJoinRequestPending(alreadyRequested);
              setShowJoinRequestDialog(true);
              setMessages([]);
            } else {
              alert('This private community is invite-only. Ask the admin for an invite link.');
              router.push('/community');
              return;
            }
            setLoading(false);
            return; // Don't load messages yet
          }
        }

        if (shouldClearRoomNotifications) {
          await clearPrivateRoomNotifications(roomId);
        }

        // Listen to messages (onChildAdded fires for existing messages first, then new ones)
        const unsubMessages = chatService.listenToMessages(roomId, (newMsg) => {
          setMessages(prev => {
            // Prevent duplicates by checking message ID
            if (prev.some(m => m.id === newMsg.id)) return prev;
            return [...prev, newMsg];
          });
        });

        // Listen to message UPDATES (edits, deletions)
        const unsubUpdates = chatService.listenToMessageUpdates(roomId, (updatedMsg) => {
          setMessages(prev => {
            return prev.map(m => m.id === updatedMsg.id ? updatedMsg : m);
          });
        });

        // Listen to room updates (for background/icon changes)
        const unsubRoom = chatService.listenToRoom(roomId, (updatedRoom) => {
          if (updatedRoom) {
            setRoom(updatedRoom);
          }
        });

        // Listen to typing indicators
        const unsubTyping = chatService.listenToTyping(roomId, (typing: any[]) => {
          const filteredTyping = typing.filter((t: any) => t.userId !== user.uid);
          const nextTypingKey = filteredTyping.map((item: any) => `${item.userId}:${item.timestamp}`).join('|');

          if (nextTypingKey === typingUsersKeyRef.current) {
            return;
          }

          typingUsersKeyRef.current = nextTypingKey;
          setTypingUsers(filteredTyping);
        });

        setLoading(false);

        return () => {
          // Clean up typing indicator
          if (typingTimeoutRef.current) {
            clearTimeout(typingTimeoutRef.current);
          }
          typingStateRef.current = { active: false, lastSentAt: 0 };
          typingUsersKeyRef.current = '';
          chatService.stopTyping(roomId).catch(() => {});
          
          // Clean up recording
          if (recordingIntervalRef.current) {
            clearInterval(recordingIntervalRef.current);
          }
          if (isRecording) {
            voiceRecorder.cancelRecording();
          }
          
          unsubMessages();
          unsubUpdates();
          unsubRoom();
          unsubTyping();
        };
      } catch (error) {
        if ((process.env.NODE_ENV === "development")) {
          console.error('Error initializing chat community:', error);
        }
        setLoading(false);
      }
    };

    init();
  }, [roomId, user, userProfile, router, searchParams, clearPrivateRoomNotifications, joinApprovalSyncKey]);

  useEffect(() => {
    if (!roomId || !user || !room || !joinRequestPending || hasMessageAccess) return;

    const unsubscribe = chatService.listenToRoom(roomId, async (updatedRoom) => {
      if (!updatedRoom) return;

      setRoom(updatedRoom);
      const participants = Array.isArray(updatedRoom.participants) ? updatedRoom.participants : [];
      const isParticipant = participants.includes(user.uid);

      if (isParticipant) {
        setJoinRequestPending(false);
        setShowJoinRequestDialog(false);
        clearPendingPrivateJoinRoom(roomId);
        await clearPrivateRoomNotifications(roomId);
        setJoinApprovalSyncKey((prev) => prev + 1);
      }
    });

    return () => {
      unsubscribe();
    };
  }, [roomId, user, room, joinRequestPending, hasMessageAccess, clearPrivateRoomNotifications, clearPendingPrivateJoinRoom, router]);

  // Handle password submission
  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim() || !roomId || !user) return;

    setJoiningRoom(true);
    setPasswordError('');

    try {
      await chatService.joinRoom(roomId, user.uid, password.trim());
      setShowPasswordDialog(false);
      setPassword('');
      setPasswordError('');
      
      // Room listener will update the state automatically
      setLoading(false);
    } catch (error: any) {
      setPasswordError(error.message || 'Incorrect password');
    } finally {
      setJoiningRoom(false);
    }
  };

  const handleJoinRequestSubmit = async () => {
    if (!roomId || !user || !room) return;
    if (joinRequestPending || requestingJoin) return;

    setJoinRequestError('');
    setRequestingJoin(true);
    const previousJoinRequests = Array.isArray(room.joinRequests) ? [...room.joinRequests] : [];

    // Optimistically mark as requested for instant feedback.
    setJoinRequestPending(true);
    setRoom((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        joinRequests: Array.from(new Set([...(prev.joinRequests || []), user.uid])),
      };
    });

    try {
      await chatService.requestToJoinRoom(roomId, user.uid);
      markPendingPrivateJoinRoom(roomId);

      // Send owner notification in background; room request is already persisted.
      void (async () => {
        try {
          const token = localStorage.getItem('token') || await user.getIdToken();
          if (!token) return;

          await fetch('/api/notifications/send-join-request', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              roomId,
              requesterName:
                userProfile?.displayName || user.displayName || user.email || 'A user',
              requesterEmail: userProfile?.email || user.email || '',
            }),
          });
        } catch (notifyError) {
          if ((process.env.NODE_ENV === 'development')) {
            console.warn('Join request notification failed:', notifyError);
          }
        }
      })();
    } catch (error: any) {
      setJoinRequestPending(false);
      clearPendingPrivateJoinRoom(roomId);
      setRoom((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          joinRequests: previousJoinRequests,
        };
      });
      setJoinRequestError(error.message || 'Failed to send join request');
    } finally {
      setRequestingJoin(false);
    }
  };

  useEffect(() => {
    if (!hasMessageAccess) return;

    const scrollContainer = messagesScrollRef.current;
    if (!scrollContainer) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
      return;
    }

    // Auto-scroll only when the user is already near the bottom.
    const distanceFromBottom = scrollContainer.scrollHeight - scrollContainer.scrollTop - scrollContainer.clientHeight;
    if (distanceFromBottom > 180) return;

    const behavior: ScrollBehavior = messages.length <= 1 ? 'auto' : 'smooth';
    const rafId = requestAnimationFrame(() => {
      messagesEndRef.current?.scrollIntoView({ behavior });
    });

    return () => cancelAnimationFrame(rafId);
  }, [messages.length, hasMessageAccess]);

  useEffect(() => {
    let isCancelled = false;

    if (!room || participantIds.length === 0) {
      setCommunityMembers([]);
      setCommunityMembersLoading(false);
      return;
    }

    const buildMemberFromSource = (participantId: string, source?: any): CommunityMember => {
      const normalizedId = String(participantId || '').trim();
      const isCurrentUser = normalizedId.length > 0 && normalizedId === String(user?.uid || '').trim();

      const localFallbackSource = isCurrentUser
        ? {
            displayName:
              String(userProfile?.displayName || '').trim() ||
              String(user?.displayName || '').trim(),
            firstName: String(userProfile?.firstName || '').trim(),
            lastName: String(userProfile?.lastName || '').trim(),
            username: String(userProfile?.username || '').trim(),
            email:
              String(userProfile?.email || '').trim() ||
              String(user?.email || '').trim(),
            avatar: (userProfile as any)?.avatar,
            avatarUrl: (userProfile as any)?.avatarUrl,
            photoURL: String(user?.photoURL || '').trim(),
            profileImage: (userProfile as any)?.profileImage,
            profilePicture: (userProfile as any)?.profilePicture,
            imageUrl: (userProfile as any)?.imageUrl,
          }
        : undefined;

      const effectiveSource = source || localFallbackSource;
      const normalizedAvatarUrl = resolveAvatarUrl(effectiveSource, localFallbackSource) || '';
      const displayName = effectiveSource
        ? String(effectiveSource.displayName || '').trim() ||
          `${String(effectiveSource.firstName || '').trim()} ${String(effectiveSource.lastName || '').trim()}`.trim() ||
          String(effectiveSource.username || '').trim() ||
          String(effectiveSource.email || '').trim() ||
          `User ${participantId.slice(0, 6)}`
        : `User ${participantId.slice(0, 6)}`;

      return {
        id: participantId,
        displayName,
        firstName: typeof effectiveSource?.firstName === 'string' ? effectiveSource.firstName : '',
        lastName: typeof effectiveSource?.lastName === 'string' ? effectiveSource.lastName : '',
        username: effectiveSource?.username,
        email: effectiveSource?.email,
        avatar: normalizedAvatarUrl,
        avatarUrl: normalizedAvatarUrl,
        photoURL: normalizedAvatarUrl,
        profileImage: normalizedAvatarUrl,
        profilePicture: normalizedAvatarUrl,
        imageUrl: normalizedAvatarUrl,
        role: participantId === room.createdBy ? 'Owner' : 'Member',
      };
    };

    // Instant UI update from available cached data (no network wait).
    setCommunityMembers((prevMembers) => {
      const prevById = new Map(prevMembers.map((member) => [member.id, member]));
      return participantIds.map((participantId) => {
        const cachedSource = communityUserIndex[participantId] || prevById.get(participantId);
        return buildMemberFromSource(participantId, cachedSource);
      });
    });

    const hasMissingProfiles = participantIds.some((participantId) => !communityUserIndex[participantId]);
    if (!hasMissingProfiles) {
      setCommunityMembersLoading(false);
      return;
    }

    const loadCommunityMembers = async () => {
      setCommunityMembersLoading(true);
      try {
        const missingIds = participantIds.filter((id) => !communityUserIndex[id]);
        
        let indexedUsers: Record<string, any> = {};
        
        if (missingIds.length > 0) {
          try {
            // Use server API with Firebase Auth fallback for robust name resolution
            const response = await authorizedFetch('/api/users/batch', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ ids: missingIds }),
            });
            if (response.ok) {
              const data = await response.json();
              indexedUsers = data.users || {};
            }
          } catch (e) {
            if ((process.env.NODE_ENV === "development")) {
              console.error('Failed to batch fetch users', e);
            }
          }
        }

        if (!isCancelled) {
          setCommunityUserIndex((prev) => ({ ...prev, ...indexedUsers }));

          const mergedIndex = { ...communityUserIndex, ...indexedUsers };
          setCommunityMembers(
            participantIds.map((participantId) => buildMemberFromSource(participantId, mergedIndex[participantId])),
          );
        }
      } catch {
        if (!isCancelled) {
          setCommunityMembers(participantIds.map((participantId) => buildMemberFromSource(participantId)));
        }
      } finally {
        if (!isCancelled) {
          setCommunityMembersLoading(false);
        }
      }
    };

    void loadCommunityMembers();

    return () => {
      isCancelled = true;
    };
  }, [participantIds, room?.createdBy, user?.uid, user?.displayName, user?.email, user?.photoURL, userProfile]);

  const beginReplyToMessage = useCallback((message: ChatMessage) => {
    if (!message.id || message.deletedForEveryone) return;
    setReplyingToMessage(message);
    window.setTimeout(() => {
      messageInputRef.current?.focus();
    }, 0);
  }, []);

  const cancelReplyToMessage = useCallback(() => {
    setReplyingToMessage(null);
  }, []);

  const resizeMessageInput = useCallback((textarea?: HTMLTextAreaElement | null) => {
    if (!textarea) return;

    textarea.style.height = 'auto';
    const maxHeight = 132;
    const nextHeight = Math.min(textarea.scrollHeight, maxHeight);
    textarea.style.height = `${Math.max(44, nextHeight)}px`;
    textarea.style.overflowY = textarea.scrollHeight > maxHeight ? 'auto' : 'hidden';
  }, []);

  useEffect(() => {
    resizeMessageInput(messageInputRef.current);
  }, [newMessage, resizeMessageInput]);

  const updateMentionState = useCallback((value: string, cursorPosition: number | null) => {
    if (cursorPosition === null || cursorPosition < 0) {
      setMentionStartIndex(null);
      setMentionQuery('');
      setSelectedMentionIndex(0);
      return;
    }

    const textBeforeCursor = value.slice(0, cursorPosition);
    const mentionMatch = /(?:^|\s)@([^\s@]*)$/.exec(textBeforeCursor);

    if (!mentionMatch) {
      setMentionStartIndex(null);
      setMentionQuery('');
      setSelectedMentionIndex(0);
      return;
    }

    setMentionStartIndex(textBeforeCursor.length - mentionMatch[1].length - 1);
    setMentionQuery(mentionMatch[1]);
    setSelectedMentionIndex(0);
  }, []);

  const insertMention = useCallback((member: CommunityMember) => {
    if (mentionStartIndex === null) return;

    const input = messageInputRef.current;
    const cursorPosition = input?.selectionStart ?? newMessage.length;
    const mentionName = member.displayName.trim() || member.username || member.email || 'User';
    const nextMessage = `${newMessage.slice(0, mentionStartIndex)}@${mentionName} ${newMessage.slice(cursorPosition)}`;
    const nextCursorPosition = mentionStartIndex + mentionName.length + 2;

    setNewMessage(nextMessage);
    setMentionStartIndex(null);
    setMentionQuery('');
    setSelectedMentionIndex(0);

    window.setTimeout(() => {
      messageInputRef.current?.focus();
      messageInputRef.current?.setSelectionRange(nextCursorPosition, nextCursorPosition);
    }, 0);
  }, [mentionStartIndex, newMessage]);

  const handleMessageInputKeyDown = useCallback((e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
      return;
    }

    if (!showMentionSuggestions) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedMentionIndex((index) => (index + 1) % mentionSuggestions.length);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedMentionIndex((index) => (index - 1 + mentionSuggestions.length) % mentionSuggestions.length);
      return;
    }

    if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      insertMention(mentionSuggestions[selectedMentionIndex] || mentionSuggestions[0]);
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setMentionStartIndex(null);
      setMentionQuery('');
      setSelectedMentionIndex(0);
    }
  }, [insertMention, mentionSuggestions, selectedMentionIndex, showMentionSuggestions]);

  const resetSwipeBubble = useCallback((animate = true) => {
    const swipe = swipeReplyRef.current;

    if (swipe.frameId !== null) {
      cancelAnimationFrame(swipe.frameId);
    }

    if (swipe.bubbleElement) {
      swipe.bubbleElement.style.transition = animate ? 'transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)' : '';
      swipe.bubbleElement.style.transform = '';
    }

    swipeReplyRef.current = {
      message: null,
      bubbleElement: null,
      frameId: null,
      startX: 0,
      startY: 0,
      offset: 0,
      active: false,
      locked: false,
    };
    setSwipingMessageId(null);
  }, []);

  const handleMessageSwipeStart = useCallback((event: React.PointerEvent<HTMLDivElement>, message: ChatMessage) => {
    if (event.pointerType !== 'touch' || !message.id || message.deletedForEveryone || editingMessageId === message.id) return;

    const bubbleElement = event.currentTarget.querySelector<HTMLDivElement>('[data-message-bubble="true"]');
    if (!bubbleElement) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    bubbleElement.style.transition = 'none';
    bubbleElement.style.willChange = 'transform';

    swipeReplyRef.current = {
      message,
      bubbleElement,
      frameId: null,
      startX: event.clientX,
      startY: event.clientY,
      offset: 0,
      active: true,
      locked: false,
    };
  }, [editingMessageId]);

  const handleMessageSwipeMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const swipe = swipeReplyRef.current;
    if (!swipe.active || !swipe.message || !swipe.bubbleElement) return;

    const deltaX = event.clientX - swipe.startX;
    const deltaY = event.clientY - swipe.startY;

    if (!swipe.locked && Math.abs(deltaY) > 12 && Math.abs(deltaY) > Math.abs(deltaX)) {
      resetSwipeBubble(false);
      return;
    }

    if (deltaX <= 0) {
      swipe.offset = 0;
      if (swipe.frameId === null) {
        swipe.frameId = requestAnimationFrame(() => {
          swipe.frameId = null;
          if (swipe.bubbleElement) {
            swipe.bubbleElement.style.transform = '';
          }
        });
      }
      return;
    }

    event.preventDefault();
    swipe.locked = true;
    const nextOffset = Math.min(84, deltaX * 0.72);
    swipe.offset = nextOffset;

    if (swipingMessageId !== swipe.message.id) {
      setSwipingMessageId(swipe.message.id || null);
    }

    if (swipe.frameId === null) {
      swipe.frameId = requestAnimationFrame(() => {
        swipe.frameId = null;
        if (swipe.bubbleElement) {
          swipe.bubbleElement.style.transform = `translate3d(${swipe.offset}px, 0, 0)`;
        }
      });
    }
  }, [resetSwipeBubble, swipingMessageId]);

  const handleMessageSwipeEnd = useCallback((event?: React.PointerEvent<HTMLDivElement>) => {
    const swipe = swipeReplyRef.current;
    const shouldReply = swipe.active && swipe.message && swipe.offset >= 54;

    if (event?.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }

    const swipedMessage = swipe.message;
    resetSwipeBubble(true);

    if (shouldReply && swipedMessage) {
      beginReplyToMessage(swipedMessage);
    }
  }, [beginReplyToMessage, resetSwipeBubble]);

  const handleSendMessage = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!newMessage.trim() && !attachmentFile) || !roomId || !user) return;
    if (!hasMessageAccess) {
      alert('You can send messages only after your join request is approved.');
      return;
    }

    const messageText = newMessage.trim();
    const fileToSend = attachmentFile;
    const replyToSend = replyingToMessage?.id
      ? {
          id: replyingToMessage.id,
          text: replyingToMessage.text || (replyingToMessage.attachment ? replyingToMessage.attachment.name : 'Attachment'),
          username: replyingToMessage.username,
          userId: replyingToMessage.userId,
        }
      : undefined;
    
    // Clear input immediately for instant feedback
    setNewMessage('');
    setReplyingToMessage(null);
    setMentionStartIndex(null);
    setMentionQuery('');
    setSelectedMentionIndex(0);
    setAttachmentFile(null);
    setAttachmentPreview(null);
    setVideoSizeComparison(null);
    
    // Stop typing indicator (don't await)
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = undefined;
    }
    typingStateRef.current = { active: false, lastSentAt: 0 };
    chatService.stopTyping(roomId).catch(() => {});

    try {
      let attachment: MessageAttachment | undefined;
      
      // Upload attachment if present
      if (fileToSend) {
        setUploadingAttachment(true);
        const isVoiceMessage = fileToSend.name.startsWith('voice-message-');
        const isImage = fileToSend.type.startsWith('image/');
        const isVideo = fileToSend.type.startsWith('video/');
        attachment = await uploadFileToR2(fileToSend, {
          isVoiceMessage,
          maxSizeBytes: isImage
            ? 1024 * 1024
            : isVideo
              ? 15 * 1024 * 1024
              : undefined,
        });
        setUploadingAttachment(false);
      }
      
      await chatService.sendMessage(roomId, messageText || '', attachment, replyToSend);
    } catch (error: any) {
      // Restore message on error
      setNewMessage(messageText);
      setReplyingToMessage(replyingToMessage);
      setMentionStartIndex(null);
      setMentionQuery('');
      setSelectedMentionIndex(0);
      if (fileToSend) {
        setAttachmentFile(fileToSend);
      }
      setUploadingAttachment(false);
      alert(`Failed to send message: ${error.message || 'Please try again.'}`);
    }
  }, [newMessage, attachmentFile, roomId, user, hasMessageAccess, replyingToMessage]);

  const handleTyping = useCallback(() => {
    if (!roomId || !user || !hasMessageAccess) return;

    const now = Date.now();
    if (!typingStateRef.current.active || now - typingStateRef.current.lastSentAt > 2000) {
      typingStateRef.current = { active: true, lastSentAt: now };
      chatService.startTyping(roomId).catch(() => {});
    }

    // Clear existing timeout
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    // Stop typing shortly after inactivity to reduce writes and UI churn.
    typingTimeoutRef.current = setTimeout(() => {
      typingStateRef.current = { active: false, lastSentAt: 0 };
      chatService.stopTyping(roomId).catch(() => {});
    }, 2200);
  }, [roomId, user, hasMessageAccess]);

  const handleMessageInputChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const value = e.target.value;
    setNewMessage(value);
    resizeMessageInput(e.target);
    updateMentionState(value, e.target.selectionStart);

    if (value.trim().length > 0) {
      handleTyping();
      return;
    }

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = undefined;
    }
    typingStateRef.current = { active: false, lastSentAt: 0 };
    chatService.stopTyping(roomId).catch(() => {});
  }, [handleTyping, resizeMessageInput, roomId, updateMentionState]);

  const handleLeaveRoom = useCallback(async () => {
    if (!roomId) return;
    
    // Clear typing indicator before leaving
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    typingStateRef.current = { active: false, lastSentAt: 0 };
    await chatService.stopTyping(roomId).catch(() => {});

    try {
      // For private communities, perform an actual membership exit.
      if (room && !room.isPublic && user?.uid) {
        const confirmed = await modernConfirm(`Exit private community "${room.name}"?`, {
          title: 'Exit Community',
          confirmText: 'Exit',
          cancelText: 'Stay',
          destructive: true,
        });
        if (!confirmed) {
          return;
        }
        await chatService.leaveRoom(roomId, user.uid);
      }

      router.push('/community');
    } catch (error: any) {
      alert(error?.message || 'Failed to exit community');
    }
  }, [roomId, room, user, router]);

  const handleBackToChat = useCallback(() => {
    router.push('/community');
  }, [router]);

  const stabilizeVideoDuration = useCallback((video: HTMLVideoElement) => {
    const duration = Number(video.duration);
    if (Number.isFinite(duration) && duration > 0) {
      return;
    }

    const restoreToStart = () => {
      video.removeEventListener('timeupdate', restoreToStart);
      try {
        video.currentTime = 0;
      } catch {
        // Best effort only.
      }
    };

    video.addEventListener('timeupdate', restoreToStart, { once: true });
    try {
      // Trigger browser duration probing for streams lacking immediate finite metadata.
      video.currentTime = 1e101;
    } catch {
      // Ignore platforms that disallow this seek probe.
    }
  }, []);

  const handleDeleteForMe = useCallback(async (message: ChatMessage) => {
    if (!roomId || !message.id) return;

    let previousMessages: ChatMessage[] | null = null;
    setMessages((prev) => {
      previousMessages = prev;
      return prev.filter((m) => m.id !== message.id);
    });

    try {
      await chatService.deleteMessageForMe(roomId, message.id);
    } catch {
      if (previousMessages) {
        setMessages(previousMessages);
      }
      alert('Failed to delete message');
    }
  }, [roomId]);

  const handleDeleteForEveryone = useCallback(async (message: ChatMessage) => {
    if (!roomId || !message.id) return;

    let previousMessages: ChatMessage[] | null = null;
    setMessages((prev) => {
      previousMessages = prev;
      return prev.filter((m) => m.id !== message.id);
    });
    setDeleteDialogOpen(false);
    setMessageToDelete(null);

    try {
      await chatService.deleteMessageForEveryone(roomId, message.id);
    } catch {
      if (previousMessages) {
        setMessages(previousMessages);
      }
      setMessageToDelete(message);
      setDeleteDialogOpen(true);
      alert('Failed to delete message for everyone');
    }
  }, [roomId]);

  const openDeleteDialog = useCallback((message: ChatMessage) => {
    setMessageToDelete(message);
    setDeleteDialogOpen(true);
  }, []);

  const startEditing = useCallback((message: ChatMessage) => {
    if (!message.id) return;
    setEditingMessageId(message.id);
    setEditText(message.text);
  }, []);

  const cancelEditing = useCallback(() => {
    setEditingMessageId(null);
    setEditText('');
  }, []);

  const saveEdit = useCallback(async () => {
    if (!roomId || !editingMessageId || !editText.trim()) return;

    const nextText = editText.trim();
    const targetMessageId = editingMessageId;
    let previousMessages: ChatMessage[] | null = null;

    setMessages((prev) => {
      previousMessages = prev;
      return prev.map((message) => (
        message.id === targetMessageId
          ? {
              ...message,
              text: nextText,
              edited: true,
              editedAt: Date.now(),
            }
          : message
      ));
    });
    cancelEditing();

    try {
      await chatService.editMessage(roomId, targetMessageId, nextText);
    } catch (error: any) {
      if (previousMessages) {
        setMessages(previousMessages);
      }
      setEditingMessageId(targetMessageId);
      setEditText(nextText);
      alert(error?.message || 'Failed to edit message');
    }
  }, [roomId, editingMessageId, editText, cancelEditing]);

  const handleFileSelect = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    let preparedFile = file;

    // Compress image attachments for all rooms to keep send payloads lightweight.
    const getVideoDurationSeconds = async (videoFile: File): Promise<number> => {
      const objectUrl = URL.createObjectURL(videoFile);
      try {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.src = objectUrl;

        const duration = await new Promise<number>((resolve, reject) => {
          const onLoaded = () => {
            cleanup();
            resolve(Number(video.duration) || 0);
          };
          const onError = () => {
            cleanup();
            reject(new Error('Failed to read video metadata'));
          };
          const cleanup = () => {
            video.removeEventListener('loadedmetadata', onLoaded);
            video.removeEventListener('error', onError);
          };

          video.addEventListener('loadedmetadata', onLoaded);
          video.addEventListener('error', onError);
        });

        return Number.isFinite(duration) && duration > 0 ? duration : 0;
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };

    if (file.type.startsWith('image/')) {
      setVideoSizeComparison(null);
      preparedFile = await compressImageFile(file, { maxSizeBytes: 1024 * 1024, maxDimension: 1600 });
      if (preparedFile.size > 1024 * 1024) {
        alert('Image must be 1MB or less. Please choose a smaller image.');
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        return;
      }
    } else if (file.type.startsWith('video/')) {
      const durationSeconds = await getVideoDurationSeconds(file);
      if (durationSeconds > 60) {
        if (pendingVideoPreviewUrl) {
          URL.revokeObjectURL(pendingVideoPreviewUrl);
        }
        setPendingVideoFile(file);
        setPendingVideoDurationSeconds(durationSeconds);
        setVideoTrimStartSeconds(0);
        setPendingVideoPreviewUrl(URL.createObjectURL(file));
        setVideoTrimDialogOpen(true);
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        return;
      }

      preparedFile = await compressVideoFile(file, {
        maxSizeBytes: 15 * 1024 * 1024,
        maxWidth: 854,
        maxHeight: 480,
        frameRate: 30,
        minVideoBitsPerSecond: 2_000_000,
        maxVideoBitsPerSecond: 2_000_000,
        audioBitsPerSecond: 96_000,
      });

      if (preparedFile.size > 15 * 1024 * 1024) {
        alert('Video must be less than 15MB after compression. Please choose a shorter video.');
        if (fileInputRef.current) {
          fileInputRef.current.value = '';
        }
        return;
      }

      setVideoSizeComparison({
        originalBytes: file.size,
        processedBytes: preparedFile.size,
      });
    } else if (file.size > 10 * 1024 * 1024) {
      setVideoSizeComparison(null);
      // Generic max size for non-public-image files.
      alert('File size must be less than 10MB');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      return;
    }

    setAttachmentFile(preparedFile);
    
    // Create preview for images
    if (preparedFile.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = () => setAttachmentPreview(reader.result as string);
      reader.readAsDataURL(preparedFile);
    } else {
      setAttachmentPreview(null);
    }
    
    // Reset file input
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  }, [pendingVideoPreviewUrl]);

  const handleVideoTrimDialogClose = useCallback(() => {
    setVideoTrimDialogOpen(false);
    setPendingVideoFile(null);
    setPendingVideoDurationSeconds(0);
    setVideoTrimStartSeconds(0);
    setVideoTrimProgressSeconds(0);
    if (pendingVideoPreviewUrl) {
      URL.revokeObjectURL(pendingVideoPreviewUrl);
      setPendingVideoPreviewUrl(null);
    }
  }, [pendingVideoPreviewUrl]);

  const handleConfirmVideoTrim = useCallback(async () => {
    if (!pendingVideoFile) return;

    let progressTimer: ReturnType<typeof setInterval> | null = null;

    try {
      setTrimmingVideo(true);
      setVideoTrimProgressSeconds(0);

      progressTimer = setInterval(() => {
        setVideoTrimProgressSeconds((prev) => Math.min(prev + 1, 60));
      }, 1000);

      const trimmedVideo = await trimVideoFile(pendingVideoFile, {
        startTimeSeconds: videoTrimStartSeconds,
        maxDurationSeconds: 60,
        maxSizeBytes: 15 * 1024 * 1024,
        maxWidth: 854,
        maxHeight: 480,
        frameRate: 30,
        minVideoBitsPerSecond: 2_000_000,
        maxVideoBitsPerSecond: 2_000_000,
        audioBitsPerSecond: 96_000,
      });

      if (trimmedVideo.size > 15 * 1024 * 1024) {
        alert('Video must be less than 15MB after trim and optimization. Please choose a shorter video.');
        return;
      }

      setVideoSizeComparison({
        originalBytes: pendingVideoFile.size,
        processedBytes: trimmedVideo.size,
      });
      setAttachmentFile(trimmedVideo);
      setAttachmentPreview(null);
      handleVideoTrimDialogClose();
    } catch (error: any) {
      alert(error?.message || 'Failed to trim video. Please try another file.');
    } finally {
      if (progressTimer) {
        clearInterval(progressTimer);
      }
      setTrimmingVideo(false);
      setVideoTrimProgressSeconds(0);
    }
  }, [pendingVideoFile, videoTrimStartSeconds, handleVideoTrimDialogClose]);

  const handleClearAttachment = useCallback(() => {
    setAttachmentFile(null);
    setAttachmentPreview(null);
    setVideoSizeComparison(null);
  }, []);

  const handleStartRecording = useCallback(async () => {
    try {
      await voiceRecorder.startRecording();
      setIsRecording(true);
      setRecordingTime(0);
      
      // Start timer
      recordingIntervalRef.current = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    } catch (error: any) {
      alert(error.message || 'Failed to start recording');
    }
  }, [voiceRecorder]);

  const handleStopRecording = useCallback(async () => {
    try {
      const audioFile = await voiceRecorder.stopRecording();
      
      // Clear timer
      if (recordingIntervalRef.current) {
        clearInterval(recordingIntervalRef.current);
        recordingIntervalRef.current = undefined;
      }
      
      setIsRecording(false);
      setRecordingTime(0);
      setAttachmentFile(audioFile);
      setAttachmentPreview(null);
    } catch (error: any) {
      alert(error.message || 'Failed to stop recording');
      setIsRecording(false);
      setRecordingTime(0);
    }
  }, [voiceRecorder]);

  const handleCancelRecording = useCallback(() => {
    voiceRecorder.cancelRecording();
    
    // Clear timer
    if (recordingIntervalRef.current) {
      clearInterval(recordingIntervalRef.current);
      recordingIntervalRef.current = undefined;
    }
    
    setIsRecording(false);
    setRecordingTime(0);
  }, [voiceRecorder]);

  const handleBackgroundImageChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      // Show preview
      const preview = createImagePreview(file);
      setBackgroundPreview(preview);
      
      // Upload to Cloudinary (but don't apply yet)
      setUploadingBackground(true);
      const result = await uploadImageToR2(file, {
        folder: 'chat-rooms/backgrounds',
        convertToWebP: true,
        webpQuality: 0.82,
        maxImageDimension: 1920,
      });

      // Stage the uploaded image
      setSelectedBackgroundImage(result);
      
      // Reset file input
      if (backgroundInputRef.current) {
        backgroundInputRef.current.value = '';
      }
      
    } catch (error: any) {
      alert(error.message || 'Failed to upload background image');
      if (backgroundPreview) {
        revokeImagePreview(backgroundPreview);
        setBackgroundPreview(null);
      }
    } finally {
      setUploadingBackground(false);
    }
  }, [backgroundPreview]);

  const handleIconImageChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      // Show preview
      const preview = createImagePreview(file);
      setIconPreview(preview);
      
      // Upload to Cloudinary (but don't apply yet)
      setUploadingIcon(true);
      const result = await uploadImageToR2(file, {
        folder: 'chat-rooms/icons',
        convertToWebP: true,
        webpQuality: 0.8,
        maxImageDimension: 512,
      });

      // Stage the uploaded image
      setSelectedIconImage(result);
      
      // Reset file input
      if (iconInputRef.current) {
        iconInputRef.current.value = '';
      }
      
    } catch (error: any) {
      alert(error.message || 'Failed to upload icon image');
      if (iconPreview) {
        revokeImagePreview(iconPreview);
        setIconPreview(null);
      }
    } finally {
      setUploadingIcon(false);
    }
  }, [iconPreview]);

  const handleSelectBackgroundFromHistory = useCallback((image: any) => {
    // Stage the selected image from history
    setSelectedBackgroundImage(image);
  }, []);

  const handleRemoveStagedBackgroundImage = useCallback(() => {
    // Stage background removal; applied when user clicks Done.
    setSelectedBackgroundImage(null);
    if (backgroundPreview) {
      revokeImagePreview(backgroundPreview);
      setBackgroundPreview(null);
    }
    if (backgroundInputRef.current) {
      backgroundInputRef.current.value = '';
    }
  }, [backgroundPreview]);

  const handleSelectIconFromHistory = useCallback((image: any) => {
    // Stage the selected image from history
    setSelectedIconImage(image);
  }, []);

  const handleRemoveStagedIconImage = useCallback(() => {
    // Stage icon removal; applied when user clicks Done.
    setSelectedIconImage(null);
    if (iconPreview) {
      revokeImagePreview(iconPreview);
      setIconPreview(null);
    }
    if (iconInputRef.current) {
      iconInputRef.current.value = '';
    }
  }, [iconPreview]);

  const handleApplySettings = useCallback(async () => {
    if (!roomId || !room) return;
    let previousRoomSnapshot: RoomType | null = null;
    
    try {
      // Check if there are actual changes
      const currentBgHash = room.backgroundImage?.hash || null;
      const selectedBgHash = selectedBackgroundImage?.hash || null;
      const backgroundChanged = selectedBgHash !== currentBgHash;

      const currentName = String(room.name || '').trim();
      const nextName = selectedRoomName.trim();
      const nameChanged = nextName !== currentName;

      const currentDescription = String(room.description || '').trim();
      const nextDescription = selectedRoomDescription.trim();
      const descriptionChanged = nextDescription !== currentDescription;
      
      const currentIconHash = room.iconImage?.hash || null;
      const selectedIconHash = selectedIconImage?.hash || null;
      const iconChanged = selectedIconHash !== currentIconHash;

      const currentVisibility = room.visibility === 'exposed' ? 'exposed' : 'private';
      const visibilityChanged = !room.isPublic && selectedRoomVisibility !== currentVisibility;

      const shouldUpdateBackground = backgroundChanged;
      const shouldUpdateIcon = iconChanged;
      previousRoomSnapshot = room;

      if (shouldUpdateBackground || shouldUpdateIcon || visibilityChanged || nameChanged || descriptionChanged) {
        // Optimistic room update so visual changes are instant.
        setRoom((prev) => {
          if (!prev) return prev;

          const nextBackgroundImage = shouldUpdateBackground
            ? selectedBackgroundImage
            : prev.backgroundImage;
          const nextIconImage = shouldUpdateIcon
            ? selectedIconImage
            : prev.iconImage;

          const existingBgHistory = prev.backgroundImageHistory || [];
          const existingIconHistory = prev.iconImageHistory || [];

          const nextVisibility = !prev.isPublic && visibilityChanged
            ? selectedRoomVisibility
            : prev.visibility;

          const nextBgHistory = shouldUpdateBackground && selectedBackgroundImage
            ? existingBgHistory.some((img: any) => img.hash === selectedBackgroundImage.hash)
              ? existingBgHistory
              : [...existingBgHistory, selectedBackgroundImage]
            : existingBgHistory;

          const nextIconHistory = shouldUpdateIcon && selectedIconImage
            ? existingIconHistory.some((img: any) => img.hash === selectedIconImage.hash)
              ? existingIconHistory
              : [...existingIconHistory, selectedIconImage]
            : existingIconHistory;

          return {
            ...prev,
            ...(nameChanged ? { name: nextName } : {}),
            ...(descriptionChanged ? { description: nextDescription } : {}),
            backgroundImage: nextBackgroundImage || undefined,
            iconImage: nextIconImage || undefined,
            ...(nextVisibility ? { visibility: nextVisibility } : {}),
            backgroundImageHistory: nextBgHistory,
            iconImageHistory: nextIconHistory,
          };
        });
      }
      
      // Apply changes if any
      if (nameChanged || descriptionChanged) {
        await chatService.updateRoomDetails(roomId, {
          ...(nameChanged ? { name: nextName } : {}),
          ...(descriptionChanged ? { description: nextDescription } : {}),
        });
      }

      if (visibilityChanged) {
        await chatService.updateRoomVisibility(roomId, selectedRoomVisibility);
      }

      if (shouldUpdateBackground || shouldUpdateIcon) {
        await chatService.updateRoomImages(
          roomId, 
          shouldUpdateBackground ? selectedBackgroundImage ?? null : undefined,
          shouldUpdateIcon ? selectedIconImage ?? null : undefined
        );
        // Room listener will automatically update the state
      }
      
      // Clean up
      if (backgroundPreview) {
        revokeImagePreview(backgroundPreview);
      }
      if (iconPreview) {
        revokeImagePreview(iconPreview);
      }
      
      // Reset state
      setBackgroundPreview(null);
      setIconPreview(null);
      setSelectedRoomName('');
      setSelectedRoomDescription('');
      setSelectedBackgroundImage(null);
      setSelectedIconImage(null);
      setSelectedRoomVisibility('private');
      setBackgroundImageTab('upload');
      setIconImageTab('upload');
      
      // Reset file inputs
      if (backgroundInputRef.current) {
        backgroundInputRef.current.value = '';
      }
      if (iconInputRef.current) {
        iconInputRef.current.value = '';
      }
      
      setSettingsDialogOpen(false);
      
    } catch (error: any) {
      // Roll back optimistic room visuals on failure.
      if (previousRoomSnapshot) {
        setRoom(previousRoomSnapshot);
      }
      alert(error.message || 'Failed to apply settings');
    }
  }, [roomId, room, selectedBackgroundImage, selectedIconImage, backgroundPreview, iconPreview, selectedRoomVisibility, selectedRoomName, selectedRoomDescription]);

  const handleCloseSettings = useCallback(() => {
    // Clean up previews when closing without applying
    if (backgroundPreview) {
      revokeImagePreview(backgroundPreview);
    }
    if (iconPreview) {
      revokeImagePreview(iconPreview);
    }
    
    // Reset state
    setBackgroundPreview(null);
    setIconPreview(null);
    setSelectedRoomName('');
    setSelectedRoomDescription('');
    setSelectedBackgroundImage(null);
    setSelectedIconImage(null);
    setSelectedRoomVisibility('private');
    setBackgroundImageTab('upload');
    setIconImageTab('upload');
    
    // Reset file inputs
    if (backgroundInputRef.current) {
      backgroundInputRef.current.value = '';
    }
    if (iconInputRef.current) {
      iconInputRef.current.value = '';
    }
    
    setSettingsDialogOpen(false);
  }, [backgroundPreview, iconPreview]);

  const insertEmoji = useCallback((emoji: string) => {
    setNewMessage(prev => prev + emoji);
    setEmojiPickerOpen(false);
  }, []);

  const handleLoadMoreMessages = useCallback(async () => {
    if (!roomId || !hasMessageAccess || loadingMore || !hasMoreMessages || messages.length === 0) return;
    
    setLoadingMore(true);
    try {
      // Get the oldest message timestamp
      const oldestTimestamp = Math.min(...messages.map(m => m.timestamp));
      
      // Load previous messages
      const previousMessages = await chatService.loadPreviousMessages(roomId, oldestTimestamp, 50);
      
      if (previousMessages.length === 0) {
        setHasMoreMessages(false);
      } else {
        setMessages(prev => {
          // Merge and deduplicate
          const merged = [...previousMessages, ...prev];
          const unique = merged.filter((msg, index, self) => 
            index === self.findIndex(m => m.id === msg.id)
          );
          return unique.sort((a, b) => a.timestamp - b.timestamp);
        });
      }
    } catch (error) {
      if ((process.env.NODE_ENV === "development")) {
        console.error('Error loading more messages:', error);
      }
      alert('Failed to load previous messages');
    } finally {
      setLoadingMore(false);
    }
  }, [roomId, hasMessageAccess, loadingMore, hasMoreMessages, messages]);

  const handleApproveJoinRequest = useCallback(async (requestUserId: string) => {
    if (!roomId || !user || !room || room.createdBy !== user.uid) return;

    const previousRoom = room;
    const previousRequester = joinRequestUsersMap[requestUserId];
    setProcessingJoinRequestUserId(requestUserId);
    setRoom((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        joinRequests: (prev.joinRequests || []).filter((uid) => uid !== requestUserId),
        participants: Array.from(new Set([...(prev.participants || []), requestUserId])),
      };
    });
    setJoinRequestUsersMap((prev) => {
      if (!prev[requestUserId]) return prev;
      const next = { ...prev };
      delete next[requestUserId];
      return next;
    });

    try {
      await (chatService as any).acceptJoinRequest(roomId, requestUserId, user.uid);
    } catch (error: any) {
      setRoom(previousRoom);
      if (previousRequester) {
        setJoinRequestUsersMap((prev) => ({
          ...prev,
          [requestUserId]: previousRequester,
        }));
      }
      alert(error.message || 'Failed to approve join request');
    } finally {
      setProcessingJoinRequestUserId(null);
    }
  }, [roomId, user, room, joinRequestUsersMap]);

  const handleRejectJoinRequest = useCallback(async (requestUserId: string) => {
    if (!roomId || !user || !room || room.createdBy !== user.uid) return;

    const previousRoom = room;
    const previousRequester = joinRequestUsersMap[requestUserId];
    setProcessingJoinRequestUserId(requestUserId);
    setRoom((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        joinRequests: (prev.joinRequests || []).filter((uid) => uid !== requestUserId),
      };
    });
    setJoinRequestUsersMap((prev) => {
      if (!prev[requestUserId]) return prev;
      const next = { ...prev };
      delete next[requestUserId];
      return next;
    });

    try {
      await (chatService as any).rejectJoinRequest(roomId, requestUserId, user.uid);
    } catch (error: any) {
      setRoom(previousRoom);
      if (previousRequester) {
        setJoinRequestUsersMap((prev) => ({
          ...prev,
          [requestUserId]: previousRequester,
        }));
      }
      alert(error.message || 'Failed to reject join request');
    } finally {
      setProcessingJoinRequestUserId(null);
    }
  }, [roomId, user, room, joinRequestUsersMap]);

  // Load all users when Add Members dialog opens
  const loadAllUsersForRoom = useCallback(async () => {
    setAddMemberLoading(true);
    try {
      const response = await usersAPI.searchUsers({ q: '' });
      const users = (response.data?.data?.users || []).map((u: any) => ({
        ...u,
        id: u._id || u.id
      }));

      // Safely normalize participants: RTDB may return an object {0:'uid',1:'uid'} or an array
      const rawParticipants = room?.participants;
      const participantIds: string[] = Array.isArray(rawParticipants)
        ? rawParticipants
        : rawParticipants && typeof rawParticipants === 'object'
          ? Object.values(rawParticipants as Record<string, string>)
          : [];

      // Track existing members for badge display (do NOT hide them)
      setExistingMemberIds(new Set(participantIds));

      // Show ALL users except the current user themselves
      const allOtherUsers = users.filter((u: any) => u.id !== user?.uid);
      setAddMemberAllUsers(allOtherUsers);
    } catch (err) {
      console.error('[AddMembers] Failed to load users:', err);
      setAddMemberAllUsers([]);
    } finally {
      setAddMemberLoading(false);
    }
  }, [room?.participants, user?.uid]);

  const loadJoinRequestUsers = useCallback(async () => {
    const joinRequestIds = Array.isArray(room?.joinRequests) ? room.joinRequests : [];
    if (joinRequestIds.length === 0) {
      setJoinRequestUsersMap({});
      return;
    }

    try {
      const response = await usersAPI.searchUsers({ q: '', limit: 500 });
      const users = response.data?.data?.users || [];
      const nextMap: Record<string, JoinRequestUser> = {};

      for (const rawUser of users) {
        const userId = String(rawUser?._id || rawUser?.id || '').trim();
        if (!userId || !joinRequestIds.includes(userId)) continue;

        nextMap[userId] = {
          id: userId,
          displayName: typeof rawUser?.displayName === 'string' ? rawUser.displayName : '',
          firstName: typeof rawUser?.firstName === 'string' ? rawUser.firstName : '',
          lastName: typeof rawUser?.lastName === 'string' ? rawUser.lastName : '',
          username: typeof rawUser?.username === 'string' ? rawUser.username : '',
          email: typeof rawUser?.email === 'string' ? rawUser.email : '',
          avatar: rawUser?.avatar,
          avatarUrl: rawUser?.avatarUrl,
          photoURL: rawUser?.photoURL,
          profileImage: rawUser?.profileImage,
          profilePicture: rawUser?.profilePicture,
          imageUrl: rawUser?.imageUrl,
        };
      }

      setJoinRequestUsersMap(nextMap);
    } catch {
      // Keep UID-only fallback view if requester details cannot be loaded.
    }
  }, [room?.joinRequests]);

  // Auto-load all users when dialog opens
  useEffect(() => {
    if (addMembersDialogOpen) {
      loadAllUsersForRoom();
    }
  }, [addMembersDialogOpen, loadAllUsersForRoom]);

  useEffect(() => {
    if (!settingsDialogOpen) return;
    if (!room || !user || room.createdBy !== user.uid) return;
    if (room.isPublic || room.visibility !== 'exposed') return;

    void loadJoinRequestUsers();
  }, [settingsDialogOpen, room, user, loadJoinRequestUsers]);

  // Client-side filter as user types
  const searchUsersForRoom = useCallback((query: string) => {
    if (!query.trim()) {
      setAddMemberSearchResults([]);
      return;
    }
    const q = query.toLowerCase();
    const filtered = addMemberAllUsers.filter((u: any) =>
      `${u.firstName} ${u.lastName}`.toLowerCase().includes(q) ||
      (u.username || '').toLowerCase().includes(q)
    );
    setAddMemberSearchResults(filtered);
  }, [addMemberAllUsers]);

  // Invite a user to the room
  const handleInviteMember = useCallback(async (member: any) => {
    if (!roomId || !room || !user) return;

    const wasInvited = invitedMemberIds.has(member.id);
    const memberName = `${member.firstName || ''} ${member.lastName || ''}`.trim() || member.username || member.email || 'member';

    // Optimistically reflect invite action in UI.
    setInvitedMemberIds((prev) => new Set([...prev, member.id]));
    setAddMemberSuccess(`Sending invitation to ${memberName}...`);
    setAddingMemberId(member.id);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 12000);
    try {
      const token = localStorage.getItem('token');
      const response = await fetch('/api/notifications/send-invitations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        signal: controller.signal,
        body: JSON.stringify({
          roomId,
          roomName: room.name,
          inviteToken: room.inviteToken,
          memberIds: [member.id],
          inviterName: userProfile?.displayName || user.displayName || user.email || 'Community admin',
          inviterEmail: userProfile?.email || user.email || '',
        })
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        let message = 'Failed to send invitation';
        const apiError = payload?.error || payload?.message;
        if (typeof apiError === 'string' && apiError.trim().length > 0) {
          message = apiError;
        }
        throw new Error(message);
      }

      const summary = payload?.data?.summary;
      if (summary && summary.sentCount === 0 && summary.skippedPendingCount > 0) {
        setAddMemberSuccess(`Invitation already pending for ${memberName}`);
      } else {
        setAddMemberSuccess(`Invitation sent to ${memberName}`);
      }
      setTimeout(() => setAddMemberSuccess(null), 1000);
    } catch (error: any) {
      if (!wasInvited) {
        setInvitedMemberIds((prev) => {
          const next = new Set(prev);
          next.delete(member.id);
          return next;
        });
      }
      const isTimeout = error?.name === 'AbortError';
      alert(isTimeout ? 'Invite request timed out. Please try again.' : (error?.message || 'Failed to send invitation'));
    } finally {
      clearTimeout(timeoutId);
      setAddingMemberId(null);
    }
  }, [roomId, room, user, userProfile, invitedMemberIds]);

  // Filter on search query change (client-side, instant)
  useEffect(() => {
    searchUsersForRoom(addMemberSearchQuery);
  }, [addMemberSearchQuery, searchUsersForRoom]);

  // Filter messages (memoized)
  const filteredMessages = useMemo(() => {
    return messages.filter((message) => {
      // Filter out messages deleted by current user
      if (message.deletedBy && message.deletedBy.includes(user?.uid || '')) {
        return false;
      }
      return true;
    });
  }, [messages, user]);

  const updateMessageScrollState = useCallback(() => {
    const container = messagesScrollRef.current;
    if (!container) return;

    setMessageScrollTop(container.scrollTop);
    setMessageViewportHeight(container.clientHeight);
    setMessageDistanceFromBottom(Math.max(0, container.scrollHeight - container.scrollTop - container.clientHeight));
  }, []);

  const showJumpToBottom = hasMessageAccess && messageDistanceFromBottom > 48;

  const scrollToLatestMessage = useCallback(() => {
    const container = messagesScrollRef.current;
    if (!container) return;

    if (scrollToBottomFrameRef.current !== null) {
      cancelAnimationFrame(scrollToBottomFrameRef.current);
      scrollToBottomFrameRef.current = null;
    }

    const startScrollTop = container.scrollTop;
    const duration = 400; // 400ms duration
    const startTime = performance.now();

    const animateScroll = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const ease = 1 - Math.pow(1 - progress, 3); // easeOutCubic

      const latestContainer = messagesScrollRef.current;
      if (!latestContainer) {
        scrollToBottomFrameRef.current = null;
        return;
      }

      const targetScrollTop = Math.max(0, latestContainer.scrollHeight - latestContainer.clientHeight);
      latestContainer.scrollTop = startScrollTop + (targetScrollTop - startScrollTop) * ease;
      updateMessageScrollState();

      if (progress < 1) {
        scrollToBottomFrameRef.current = requestAnimationFrame(animateScroll);
      } else {
        scrollToBottomFrameRef.current = null;
        setMessageDistanceFromBottom(0);
      }
    };

    scrollToBottomFrameRef.current = requestAnimationFrame(animateScroll);
  }, [updateMessageScrollState]);

  useEffect(() => {
    const container = messagesScrollRef.current;
    if (!container) return;

    let rafId = 0;

    const handleScroll = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(updateMessageScrollState);
    };

    const resizeObserver = new ResizeObserver(() => {
      updateMessageScrollState();
    });

    updateMessageScrollState();
    container.addEventListener('scroll', handleScroll, { passive: true });
    resizeObserver.observe(container);
    if (messagesContentRef.current) {
      resizeObserver.observe(messagesContentRef.current);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      container.removeEventListener('scroll', handleScroll);
      resizeObserver.disconnect();
    };
  }, [updateMessageScrollState]);

  useEffect(() => {
    return () => {
      if (scrollToBottomFrameRef.current !== null) {
        cancelAnimationFrame(scrollToBottomFrameRef.current);
      }
    };
  }, []);

  const virtualizedMessages = useMemo(() => {
    const source = hasMessageAccess ? filteredMessages : [];
    if (source.length === 0) {
      return {
        enabled: false,
        items: [] as Array<{ message: ChatMessage; index: number }>,
        topSpacer: 0,
        bottomSpacer: 0,
        rowOffsets: [] as number[],
      };
    }

    if (source.length < 40 || messageViewportHeight <= 0) {
      return {
        enabled: false,
        items: source.map((message, index) => ({ message, index })),
        topSpacer: 0,
        bottomSpacer: 0,
        rowOffsets: source.map((_, index) => index * estimateMessageRowHeight(source[index])),
      };
    }

    const rowHeights = source.map(estimateMessageRowHeight);
    const rowOffsets = new Array<number>(source.length);
    let totalHeight = 0;

    for (let i = 0; i < source.length; i += 1) {
      rowOffsets[i] = totalHeight;
      totalHeight += rowHeights[i];
    }

    const viewportTop = Math.max(0, messageScrollTop - 600);
    const viewportBottom = messageScrollTop + messageViewportHeight + 600;

    let startIndex = 0;
    while (startIndex < source.length && rowOffsets[startIndex] + rowHeights[startIndex] < viewportTop) {
      startIndex += 1;
    }

    let endIndex = startIndex;
    while (endIndex < source.length && rowOffsets[endIndex] < viewportBottom) {
      endIndex += 1;
    }

    startIndex = Math.max(0, startIndex - 6);
    endIndex = Math.min(source.length - 1, endIndex + 6);

    const visibleItems = source
      .slice(startIndex, endIndex + 1)
      .map((message, idx) => ({ message, index: startIndex + idx }));

    const topSpacer = rowOffsets[startIndex] ?? 0;
    const lastOffset = rowOffsets[endIndex] ?? 0;
    const lastHeight = rowHeights[endIndex] ?? 0;
    const bottomSpacer = Math.max(0, totalHeight - (lastOffset + lastHeight));

    return {
      enabled: true,
      items: visibleItems,
      topSpacer,
      bottomSpacer,
      rowOffsets,
    };
  }, [filteredMessages, hasMessageAccess, messageScrollTop, messageViewportHeight]);

  useEffect(() => {
    updateMessageScrollState();
  }, [filteredMessages.length, typingUsers.length, virtualizedMessages.topSpacer, virtualizedMessages.bottomSpacer, updateMessageScrollState]);

  const scrollToMessage = useCallback((messageId?: string) => {
    const targetId = String(messageId || '').trim();
    if (!targetId) return;

    const targetIndex = filteredMessages.findIndex((message) => message.id === targetId);
    if (targetIndex < 0) {
      alert('Original message is not loaded yet.');
      return;
    }

    const container = messagesScrollRef.current;
    if (!container) return;

    const existingElement = container.querySelector<HTMLElement>(`[data-message-id="${targetId}"]`);
    if (existingElement) {
      existingElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else {
      const targetTop = virtualizedMessages.rowOffsets[targetIndex] ?? 0;
      container.scrollTo({
        top: Math.max(0, targetTop - Math.floor(container.clientHeight * 0.35)),
        behavior: 'smooth',
      });
    }

    setHighlightedMessageId(targetId);
    window.setTimeout(() => {
      setHighlightedMessageId((currentId) => (currentId === targetId ? null : currentId));
    }, 1600);
  }, [filteredMessages, virtualizedMessages.rowOffsets]);

  useEffect(() => {
    const candidateUserIds = Array.from(
      new Set(
        messages
          .slice(-80)
          .map((message) => message.userId)
          .filter((userId): userId is string => typeof userId === 'string' && userId.length > 0)
      )
    );

    if (candidateUserIds.length === 0) return;

    const unsubscribers = candidateUserIds.map((userId) => {
      const userRef = doc(firestoreDb, 'users', userId);

      return onSnapshot(userRef, (snapshot) => {
        const avatarUrl = snapshot.exists() ? resolveAvatarUrl(snapshot.data() as Record<string, unknown>) : '';

        setUserAvatarMap((prev) => {
          if (avatarUrl && prev[userId] === avatarUrl) return prev;
          if (!avatarUrl && !prev[userId]) return prev;

          const next = { ...prev };
          if (avatarUrl) {
            next[userId] = avatarUrl;
          } else {
            delete next[userId];
          }

          return next;
        });
      });
    });

    return () => {
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    };
  }, [messages]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary mx-auto"></div>
          <p className="mt-4 text-muted-foreground">Loading community...</p>
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Card className="p-6">
          <p className="text-muted-foreground">Community not found</p>
          <Button onClick={() => router.push('/community')} className="mt-4">
            Back to Chat
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <>
      {/* Password Dialog */}
      <Dialog open={showPasswordDialog} onOpenChange={(open) => {
        if (!open) router.push('/community'); // Go back if dialog is closed
        setShowPasswordDialog(open);
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="h-5 w-5" />
              Password Required
            </DialogTitle>
            <DialogDescription>
              Enter the password to join "{room?.name}"
            </DialogDescription>
          </DialogHeader>
          
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="password">Community Password</Label>
              <Input
                id="password"
                type="password"
                placeholder="Enter community password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              {passwordError && (
                <p className="text-sm text-destructive">{passwordError}</p>
              )}
            </div>
            
            <div className="flex gap-2">
              <Button 
                type="button" 
                variant="outline" 
                className="flex-1"
                onClick={() => router.push('/community')}
              >
                Cancel
              </Button>
              <Button type="submit" className="flex-1" disabled={joiningRoom}>
                {joiningRoom ? 'Joining...' : 'Join Community'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Exposed Private Room Join Request Dialog */}
      <Dialog open={showJoinRequestDialog} onOpenChange={(open) => {
        if (!open) router.push('/community');
        setShowJoinRequestDialog(open);
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="h-5 w-5" />
              Request Access
            </DialogTitle>
            <DialogDescription>
              This is an exposed private community. Send a join request to the community admin for "{room?.name}".
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {joinRequestError && <p className="text-sm text-destructive">{joinRequestError}</p>}
            {joinRequestPending && (
              <p className="text-sm text-muted-foreground">
                Join request already sent. Please wait for admin approval.
              </p>
            )}

            <div className="flex gap-2">
              <Button
                type="button"
                variant="outline"
                className="flex-1"
                onClick={() => router.push('/community')}
              >
                Back
              </Button>
              <Button
                type="button"
                className="flex-1"
                disabled={joinRequestPending || requestingJoin}
                onClick={handleJoinRequestSubmit}
              >
                {requestingJoin ? 'Sending...' : joinRequestPending ? 'Request Sent' : 'Send Request'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="h-5 w-5 text-destructive" />
              Delete Message for Everyone?
            </DialogTitle>
            <DialogDescription>
              This message will be deleted for all participants in this chat. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          
          <div className="flex gap-2 mt-4">
            <Button 
              type="button" 
              variant="outline" 
              className="flex-1"
              onClick={() => {
                setDeleteDialogOpen(false);
                setMessageToDelete(null);
              }}
            >
              Cancel
            </Button>
            <Button 
              variant="destructive" 
              className="flex-1"
              onClick={() => messageToDelete && handleDeleteForEveryone(messageToDelete)}
            >
              Delete for Everyone
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Community Members Dialog */}
      <Dialog
        open={membersDialogOpen}
        onOpenChange={(open) => {
          setMembersDialogOpen(open);
          if (!open) {
            setMembersSearchInput('');
          }
        }}
      >
        <DialogContent className="sm:max-w-xl w-[95vw] sm:w-full">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-emerald-600" />
              Community Members
            </DialogTitle>
            <DialogDescription>
              {participantIds.length} member{participantIds.length !== 1 ? 's' : ''} in {room.name}
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search by name or email"
                value={membersSearchInput}
                onChange={(e) => setMembersSearchInput(e.target.value)}
                className="pl-9"
              />
            </div>

          </div>

          <div className="max-h-[60vh] overflow-y-auto rounded-xl border border-border bg-card/60">
            {communityMembersLoading && communityMembers.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading members...
              </div>
            ) : filteredCommunityMembers.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {membersSearchInput.trim() ? `No users match "${membersSearchInput}"` : 'No members found'}
              </p>
            ) : (
              <div className="divide-y divide-border/70">
                {communityMembersLoading && (
                  <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Updating member details...
                  </div>
                )}
                {filteredCommunityMembers.map((member) => {
                  const memberAvatar = resolveAvatarUrl(
                    member as Record<string, unknown>,
                    communityUserIndex[member.id] as Record<string, unknown> | undefined,
                  );
                  const trimmedFirstName = member.firstName?.trim() || '';
                  const trimmedLastName = member.lastName?.trim() || '';
                  const trimmedUsername = member.username?.trim() || '';
                  const fullName = [trimmedFirstName, trimmedLastName].filter(Boolean).join(' ');
                  const displayTitle = fullName || member.displayName;
                  
                  return (
                    <div key={member.id} className="flex items-start justify-between gap-3 px-3 py-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <Avatar className="h-9 w-9 shrink-0">
                          <AvatarImage src={memberAvatar || undefined} alt={displayTitle} />
                          <AvatarFallback>
                            {displayTitle.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0 space-y-0.5">
                          <p className="truncate text-sm font-semibold">{displayTitle}</p>
                          {trimmedUsername && (
                            <p className="truncate text-xs text-muted-foreground">
                              @{trimmedUsername}
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0 pt-0.5">
                        <Badge variant={member.role === 'Owner' ? 'default' : 'secondary'}>
                          {member.role}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Add Members Dialog */}
      <Dialog open={addMembersDialogOpen} onOpenChange={(open) => {
        setAddMembersDialogOpen(open);
        if (!open) {
          setAddMemberSearchQuery('');
          setAddMemberSearchResults([]);
          setAddMemberAllUsers([]);
          setAddMemberSuccess(null);
          setInvitedMemberIds(new Set());
          setExistingMemberIds(new Set());
        }
      }}>
        <DialogContent className="sm:max-w-md w-[95vw] sm:w-full">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-blue-600" />
              Add Members
            </DialogTitle>
            <DialogDescription>
              Invite users to join <strong>{room.name}</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 mt-2">
            {/* Search input */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Filter by name or username..."
                value={addMemberSearchQuery}
                onChange={(e) => setAddMemberSearchQuery(e.target.value)}
                className="pl-9 h-10"
                autoFocus
              />
              {addMemberSearchQuery && (
                <button
                  type="button"
                  onClick={() => setAddMemberSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {/* User list */}
            {addMemberLoading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading users...
              </div>
            ) : (() => {
              const displayList = addMemberSearchQuery.trim() ? addMemberSearchResults : addMemberAllUsers;
              return displayList.length > 0 ? (
                <div className="border rounded-xl divide-y max-h-72 overflow-y-auto">
                  {addMemberSearchQuery.trim() && (
                    <div className="px-3 py-1.5 bg-muted/40 text-xs text-muted-foreground">
                      {displayList.length} result{displayList.length !== 1 ? 's' : ''} for "{addMemberSearchQuery}"
                    </div>
                  )}
                  {!addMemberSearchQuery.trim() && (
                    <div className="px-3 py-1.5 bg-muted/40 text-xs text-muted-foreground">
                      {displayList.length} user{displayList.length !== 1 ? 's' : ''} available
                    </div>
                  )}
                  {displayList.map((result) => {
                    const isInvited = invitedMemberIds.has(result.id);
                    const isInviting = addingMemberId === result.id;
                    const isAlreadyMember = existingMemberIds.has(result.id);
                    const avatarSrc =
                      resolveAvatarUrl(result as Record<string, unknown>) ||
                      userAvatarMap[result.id] ||
                      '';
                    const fullName = `${result.firstName || ''} ${result.lastName || ''}`.trim() || result.displayName || result.email || 'User';
                    const fallbackInitial = (result.firstName?.[0] || result.displayName?.[0] || result.username?.[0] || '?').toUpperCase();
                    return (
                      <div
                        key={result.id}
                        className="flex items-center justify-between px-3 py-2.5 hover:bg-muted/40 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar className="h-8 w-8 shrink-0">
                            <AvatarImage src={avatarSrc || undefined} alt={fullName} />
                            <AvatarFallback className="bg-linear-to-br from-blue-400 to-indigo-500 text-white text-xs font-semibold">
                              {fallbackInitial}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0">
                            <p className="text-sm font-medium truncate">{fullName}</p>
                            <p className="text-xs text-muted-foreground truncate">
                              {result.username ? `@${result.username}` : (result.email || '')}
                            </p>
                          </div>
                        </div>
                        <Button
                          size="sm"
                          variant={isAlreadyMember || isInvited ? 'ghost' : 'outline'}
                          className={`h-8 px-3 text-xs shrink-0 ml-2 ${
                            isAlreadyMember
                              ? 'text-slate-500 border-slate-200 bg-slate-50 cursor-default'
                              : isInvited
                              ? 'text-green-600 border-green-200 bg-green-50 cursor-default'
                              : 'text-blue-600 border-blue-300 hover:bg-blue-50'
                          }`}
                          onClick={() => !isAlreadyMember && !isInvited && handleInviteMember(result)}
                          disabled={isInviting || isInvited || isAlreadyMember}
                        >
                          {isInviting ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : isAlreadyMember ? (
                            'In Community'
                          ) : isInvited ? (
                            <><Check className="h-3.5 w-3.5 mr-1" />Invited</>
                          ) : (
                            'Invite'
                          )}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              ) : addMemberSearchQuery.trim() ? (
                <p className="text-center text-sm text-muted-foreground py-8">No users match "{addMemberSearchQuery}"</p>
              ) : (
                <p className="text-center text-sm text-muted-foreground py-8">No users available to add</p>
              );
            })()}

            {/* Success banner */}
            {addMemberSuccess && (
              <div className="flex items-center gap-2 rounded-lg bg-green-50 border border-green-200 px-3 py-2 text-sm text-green-700">
                <Check className="h-4 w-4 shrink-0" />
                {addMemberSuccess}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Settings Dialog */}
      <Dialog open={settingsDialogOpen} onOpenChange={(open) => !open && handleCloseSettings()}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto w-[95vw] sm:w-full">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base sm:text-lg">
              <Settings className="h-4 w-4 sm:h-5 sm:w-5" />
              Community Settings
            </DialogTitle>
            <DialogDescription>
              Customize the appearance of your chat community by uploading new images or selecting from previous uploads.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 sm:space-y-6 mt-4">
            {room && (
              <div className="space-y-3">
                <Label htmlFor="community-name" className="text-sm font-medium">Community Name</Label>
                <Input
                  id="community-name"
                  value={selectedRoomName}
                  onChange={(e) => setSelectedRoomName(e.target.value)}
                  maxLength={80}
                  placeholder="Enter community name"
                  className="h-11"
                />
                <p className="text-xs text-muted-foreground">
                  Visible to everyone who can access the community.
                </p>

                <Label htmlFor="community-description" className="text-sm font-medium">Community Description</Label>
                <textarea
                  id="community-description"
                  value={selectedRoomDescription}
                  onChange={(e) => setSelectedRoomDescription(e.target.value)}
                  maxLength={240}
                  placeholder="Write a short description"
                  className="min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                />
                <p className="text-xs text-muted-foreground">
                  A short intro shown in community cards and header.
                </p>
              </div>
            )}

            {/* Background Image Section */}
            <div className="space-y-3">
              <Label className="text-sm font-medium">Background Image</Label>
              
              <Tabs value={backgroundImageTab} onValueChange={(v) => setBackgroundImageTab(v as 'upload' | 'history')}>
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="upload">Upload New</TabsTrigger>
                  <TabsTrigger value="history">
                    Previous ({room.backgroundImageHistory?.length || 0})
                  </TabsTrigger>
                </TabsList>
                
                <TabsContent value="upload" className="space-y-3 mt-4">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                    {backgroundPreview || selectedBackgroundImage ? (
                      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-lg border-2 border-border overflow-hidden">
                        <img 
                          src={backgroundPreview || selectedBackgroundImage?.url} 
                          alt="Background preview" 
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      </div>
                    ) : (
                      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-lg border-2 border-dashed border-border flex items-center justify-center bg-muted">
                        <span className="text-xs text-muted-foreground">No image</span>
                      </div>
                    )}
                    <div className="flex-1">
                      <Input
                        ref={backgroundInputRef}
                        id="background-image"
                        type="file"
                        accept="image/*"
                        onChange={handleBackgroundImageChange}
                        disabled={uploadingBackground}
                        className="cursor-pointer"
                      />
                      {uploadingBackground && (
                        <p className="text-xs text-muted-foreground mt-1">Uploading...</p>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleRemoveStagedBackgroundImage}
                      disabled={uploadingBackground || (!selectedBackgroundImage && !backgroundPreview)}
                      className="gap-1.5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove Background
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Recommended: 1920x1080px or larger. Max 5MB.
                  </p>
                </TabsContent>
                
                <TabsContent value="history" className="mt-4">
                  {room.backgroundImageHistory && room.backgroundImageHistory.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 sm:gap-3">
                      {room.backgroundImageHistory.map((image, index) => (
                        <div 
                          key={`bg-${index}-${image.hash}`}
                          className={`relative rounded-lg overflow-hidden border-2 cursor-pointer transition-all hover:scale-105 ${
                            selectedBackgroundImage?.hash === image.hash
                              ? 'border-primary ring-2 ring-primary' 
                              : 'border-border hover:border-primary'
                          }`}
                          onClick={() => handleSelectBackgroundFromHistory(image)}
                        >
                          <img 
                            src={image.url} 
                            alt={`Background ${index + 1}`}
                            className="w-full h-24 object-cover"
                            loading="lazy"
                          />
                          {selectedBackgroundImage?.hash === image.hash && (
                            <div className="absolute top-1 right-1 bg-primary text-primary-foreground rounded-full p-1">
                              <Check className="h-3 w-3" />
                            </div>
                          )}
                          <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-white text-xs p-1 text-center">
                            {new Date(image.createdAt).toLocaleDateString()}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-muted-foreground">
                      <p>No previous background images</p>
                      <p className="text-xs mt-1">Upload an image to start building your history</p>
                    </div>
                  )}
                </TabsContent>
              </Tabs>
            </div>

            {/* Icon Image Section */}
            <div className="space-y-3">
              <Label className="text-sm font-medium">Community Icon</Label>
              
              <Tabs value={iconImageTab} onValueChange={(v) => setIconImageTab(v as 'upload' | 'history')}>
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="upload">Upload New</TabsTrigger>
                  <TabsTrigger value="history">
                    Previous ({room.iconImageHistory?.length || 0})
                  </TabsTrigger>
                </TabsList>
                
                <TabsContent value="upload" className="space-y-3 mt-4">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                    {iconPreview || selectedIconImage ? (
                      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-border overflow-hidden">
                        <img 
                          src={iconPreview || selectedIconImage?.url} 
                          alt="Icon preview" 
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      </div>
                    ) : (
                      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-dashed border-border flex items-center justify-center bg-muted">
                        <Lock className="h-8 w-8 text-muted-foreground" />
                      </div>
                    )}
                    <div className="flex-1">
                      <Input
                        ref={iconInputRef}
                        id="icon-image"
                        type="file"
                        accept="image/*"
                        onChange={handleIconImageChange}
                        disabled={uploadingIcon}
                        className="cursor-pointer"
                      />
                      {uploadingIcon && (
                        <p className="text-xs text-muted-foreground mt-1">Uploading...</p>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleRemoveStagedIconImage}
                      disabled={uploadingIcon || (!selectedIconImage && !iconPreview)}
                      className="gap-1.5"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove Icon
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Recommended: Square image, 512x512px or larger. Max 5MB.
                  </p>
                </TabsContent>
                
                <TabsContent value="history" className="mt-4">
                  {room.iconImageHistory && room.iconImageHistory.length > 0 ? (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 sm:gap-3">
                      {room.iconImageHistory.map((image, index) => (
                        <div 
                          key={`icon-${index}-${image.hash}`}
                          className={`relative rounded-full overflow-hidden border-2 cursor-pointer transition-all hover:scale-105 ${
                            selectedIconImage?.hash === image.hash
                              ? 'border-primary ring-2 ring-primary' 
                              : 'border-border hover:border-primary'
                          }`}
                          onClick={() => handleSelectIconFromHistory(image)}
                        >
                          <img 
                            src={image.url} 
                            alt={`Icon ${index + 1}`}
                            className="w-full h-16 sm:h-20 object-cover"
                            loading="lazy"
                          />
                          {selectedIconImage?.hash === image.hash && (
                            <div className="absolute top-1 right-1 bg-primary text-primary-foreground rounded-full p-1">
                              <Check className="h-3 w-3" />
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-8 text-muted-foreground">
                      <p>No previous icon images</p>
                      <p className="text-xs mt-1">Upload an icon to start building your history</p>
                    </div>
                  )}
                </TabsContent>
              </Tabs>
            </div>

            {room && !room.isPublic && user?.uid === room.createdBy && (
              <div className="space-y-3">
                <Label className="text-sm font-medium">Community Visibility</Label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setSelectedRoomVisibility('exposed')}
                    className={`justify-start gap-2 h-auto py-3 px-4 ${
                      selectedRoomVisibility === 'exposed'
                        ? 'border-green-400 bg-green-50 text-green-700 dark:bg-green-950/30 dark:text-green-300'
                        : 'border-border'
                    }`}
                  >
                    <Eye className="h-4 w-4" />
                    <span className="flex flex-col items-start text-left">
                      <span className="font-semibold">Exposed</span>
                      <span className="text-xs opacity-80">Visible to everyone, join requests enabled</span>
                    </span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setSelectedRoomVisibility('private')}
                    className={`justify-start gap-2 h-auto py-3 px-4 ${
                      selectedRoomVisibility === 'private'
                        ? 'border-blue-400 bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-300'
                        : 'border-border'
                    }`}
                  >
                    <EyeOff className="h-4 w-4" />
                    <span className="flex flex-col items-start text-left">
                      <span className="font-semibold">Private</span>
                      <span className="text-xs opacity-80">Hidden from browse view, invite only</span>
                    </span>
                  </Button>
                </div>
              </div>
            )}

            {/* Join Requests Section (Admin only for exposed private rooms) */}
            {user && room.createdBy === user.uid && !room.isPublic && room.visibility === 'exposed' && (
              <div className="space-y-3">
                <Label className="text-sm font-medium">Join Requests ({room.joinRequests?.length || 0})</Label>

                {room.joinRequests && room.joinRequests.length > 0 ? (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {room.joinRequests.map((requestUserId) => (
                      (() => {
                        const requester = joinRequestUsersMap[requestUserId];
                        const requesterDisplayName =
                          requester?.displayName?.trim() ||
                          `${requester?.firstName || ''} ${requester?.lastName || ''}`.trim() ||
                          requester?.username?.trim() ||
                          requester?.email?.trim() ||
                          requestUserId;
                        const requesterAvatar = resolveAvatarUrl(requester);

                        return (
                      <div
                        key={requestUserId}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2"
                      >
                        <div className="min-w-0 flex items-start gap-3">
                          <Avatar className="h-9 w-9 shrink-0 border border-border/70">
                            {requesterAvatar ? (
                              <AvatarImage src={requesterAvatar} alt={requesterDisplayName} />
                            ) : null}
                            <AvatarFallback>
                              {requesterDisplayName.charAt(0).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-medium truncate">{requesterDisplayName}</p>
                            {requester?.username && (
                              <p className="text-xs text-muted-foreground truncate">Username: {requester.username}</p>
                            )}
                            {requester?.email && (
                              <p className="text-xs text-muted-foreground truncate">Email: {requester.email}</p>
                            )}
                            <p className="text-xs text-muted-foreground truncate">User ID: {requestUserId}</p>
                            <p className="text-xs text-muted-foreground">Requested access to this room</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={processingJoinRequestUserId === requestUserId}
                            onClick={() => handleRejectJoinRequest(requestUserId)}
                            className="h-8"
                          >
                            <X className="h-3.5 w-3.5 mr-1" />
                            Reject
                          </Button>
                          <Button
                            type="button"
                            title="Community Settings"
                            disabled={processingJoinRequestUserId === requestUserId}
                            onClick={() => handleApproveJoinRequest(requestUserId)}
                            className="h-8"
                          >
                            <Check className="h-3.5 w-3.5 mr-1" />
                            Approve
                          </Button>
                        </div>
                      </div>
                        );
                      })()
                    ))}
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
                    No pending join requests.
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 mt-6">
            <Button variant="outline" onClick={handleCloseSettings}>
              Cancel
            </Button>
            <Button 
              onClick={handleApplySettings}
            >
              Done
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Video Trim Dialog */}
      <Dialog open={videoTrimDialogOpen} onOpenChange={(open) => {
        if (!open) {
          handleVideoTrimDialogClose();
        }
      }}>
        <DialogContent className="sm:max-w-2xl w-[95vw] sm:w-full">
          <DialogHeader>
            <DialogTitle>Trim Video To 60 Seconds</DialogTitle>
            <DialogDescription>
              Select where your 60-second clip should start.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 mt-2">
            {pendingVideoPreviewUrl ? (
              <video
                ref={videoTrimPreviewRef}
                src={pendingVideoPreviewUrl}
                controls
                className="w-full max-h-72 rounded-lg border"
                preload="metadata"
                onPlay={() => setPreviewPlaying(true)}
                onPause={() => setPreviewPlaying(false)}
                onLoadedMetadata={(event) => {
                  const duration = Number(event.currentTarget.duration) || 0;
                  if (duration > 0 && Number.isFinite(duration)) {
                    setPendingVideoDurationSeconds(duration);
                    const maxStart = Math.max(0, Math.floor(duration) - 60);
                    setVideoTrimStartSeconds((prev) => Math.min(prev, maxStart));
                  }
                }}
                onSeeked={(event) => {
                  // Sync trim slider only when user explicitly seeks in native controls.
                  if (trimmingVideo || previewPlaying) return;
                  const duration = pendingVideoDurationSeconds > 0
                    ? pendingVideoDurationSeconds
                    : Number(event.currentTarget.duration) || 0;
                  const maxStart = Math.max(0, Math.floor(duration) - 60);
                  const nextStart = Math.min(
                    Math.max(0, Math.floor(event.currentTarget.currentTime || 0)),
                    maxStart
                  );
                  setVideoTrimStartSeconds((prev) => (prev === nextStart ? prev : nextStart));
                }}
              />
            ) : null}

            <div className="space-y-2">
              <div className="flex items-center justify-between text-sm text-muted-foreground">
                <span>Start: {formatDuration(videoTrimStartSeconds)}</span>
                <span>End: {formatDuration(Math.min(Math.floor(pendingVideoDurationSeconds || videoTrimStartSeconds + 60), videoTrimStartSeconds + 60))}</span>
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(0, Math.floor(pendingVideoDurationSeconds) - 60)}
                step={1}
                value={videoTrimStartSeconds}
                onChange={(e) => {
                  const nextStart = Number(e.target.value) || 0;
                  setVideoTrimStartSeconds(nextStart);
                  const preview = videoTrimPreviewRef.current;
                  if (preview && Number.isFinite(preview.duration)) {
                    preview.currentTime = Math.min(Math.max(0, nextStart), Math.max(0, Math.floor(preview.duration) - 1));
                  }
                }}
                className="w-full"
              />
              <p className="text-xs text-muted-foreground">
                Original duration: {formatDuration(Math.floor(pendingVideoDurationSeconds))}. Uploads are limited to a 60-second clip.
              </p>

              {trimmingVideo && (
                <p className="text-xs text-amber-600 dark:text-amber-400">
                  Trimming in progress... {formatDuration(videoTrimProgressSeconds)} / 1:00
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={handleVideoTrimDialogClose}
                disabled={trimmingVideo}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleConfirmVideoTrim}
                disabled={trimmingVideo}
              >
                {trimmingVideo ? 'Trimming...' : 'Trim & Attach'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Main Chat UI */}
      <div className="flex h-dvh bg-background overflow-hidden">
        {/* Main Chat Area */}
        <div className="relative flex-1 flex flex-col min-h-0">
          {/* Header */}
          <div 
            className="border-b p-2 sm:p-3 md:p-4 flex flex-nowrap items-center gap-2 sm:gap-3 backdrop-blur-md shadow-sm shrink-0"
            style={imageColors ? {
              backgroundColor: `${imageColors.accent}20`,
              borderBottomColor: `${imageColors.primary}40`
            } : { backgroundColor: 'hsl(var(--card) / 0.8)' }}
          >
            <Button
              variant="ghost"
              size="icon"
              onClick={handleBackToChat}
              title="Back to chats"
              className="group h-8 w-8 sm:h-9 sm:w-9 shrink-0"
            >
              <ArrowLeft className="h-4 w-4 transition-transform duration-200 ease-out group-hover:-translate-x-0.5 group-active:scale-90" />
            </Button>
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 overflow-hidden pr-1">
              {/* Room Icon */}
              {room.iconImage ? (
                <Avatar 
                  className="h-8 w-8 sm:h-10 md:h-12 sm:w-10 md:w-12 border-2 shrink-0"
                  style={imageColors ? {
                    borderColor: `${imageColors.primary}60`
                  } : { borderColor: 'hsl(var(--primary) / 0.2)' }}
                >
                  <AvatarImage src={room.iconImage.url} alt={room.name} />
                  <AvatarFallback>{room.name.substring(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
              ) : (
                <div 
                  className="p-1.5 sm:p-2 rounded-lg sm:rounded-xl shadow-md shrink-0"
                  style={imageColors ? {
                    background: `linear-gradient(135deg, ${imageColors.primary} 0%, ${imageColors.accent} 100%)`
                  } : undefined}
                >
                  <Lock className="h-4 w-4 sm:h-5 md:h-6 sm:w-5 md:w-6 text-black dark:text-white" />
                </div>
              )}
              <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xs sm:text-base md:text-lg lg:text-xl font-bold truncate leading-tight">{room.name}</h2>
                    {!room.isPublic && (
                      <Badge
                        variant="outline"
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide border-2 ${
                          room.visibility === 'exposed'
                            ? 'border-green-500 bg-green-100 text-green-800 dark:border-green-500/50 dark:bg-green-950/50 dark:text-green-300'
                            : 'border-blue-500 bg-blue-100 text-blue-800 dark:border-blue-500/50 dark:bg-blue-950/50 dark:text-blue-300'
                        }`}
                      >
                        {room.visibility === 'exposed' ? 'Exposed' : 'Private'}
                      </Badge>
                    )}
                  </div>
                {room.description && (
                  <p className="hidden sm:block text-[10px] sm:text-xs md:text-sm text-muted-foreground truncate">{room.description}</p>
                )}
              </div>
            </div>
            <div className="ml-auto flex w-auto items-center justify-end gap-1 sm:gap-1.5 md:gap-2 shrink-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setMembersDialogOpen(true)}
                className="h-8 sm:h-9 px-2 sm:px-3 shrink-0"
                title="View community members"
              >
                <Users className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                <span className="ml-1.5 text-[10px] sm:text-xs font-semibold">{participantIds.length}</span>
                <span className="ml-1 hidden md:inline">Members</span>
              </Button>
              <div className="shrink-0 max-[340px]:hidden">
                <ModeToggle />
              </div>
              {canManageCurrentCommunity && (
                <>
                  <div className="hidden sm:flex items-center gap-1 sm:gap-1.5 md:gap-2">
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => setAddMembersDialogOpen(true)}
                      title="Add Members"
                      className="h-8 w-8 sm:h-9 sm:w-9 shrink-0"
                    >
                      <UserPlus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => setSettingsDialogOpen(true)}
                      title="Community Settings"
                      className="h-8 w-8 sm:h-9 sm:w-9 shrink-0"
                    >
                      <Settings className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </Button>
                  </div>

                  <DropdownMenu>
                    <DropdownMenuTrigger asChild className="sm:hidden">
                      <Button
                        variant="outline"
                        size="icon"
                        title="Community Actions"
                        className="h-8 w-8 shrink-0"
                      >
                        <MoreVertical className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                      <DropdownMenuItem onClick={() => setAddMembersDialogOpen(true)}>
                        <UserPlus className="mr-2 h-4 w-4" />
                        Add Members
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => setSettingsDialogOpen(true)}>
                        <Settings className="mr-2 h-4 w-4" />
                        Community Settings
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={handleLeaveRoom}>
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        {room.isPublic ? 'Leave Room' : 'Exit Community'}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              )}
              <Button 
                variant="outline" 
                onClick={handleLeaveRoom}
                className="hidden sm:inline-flex h-8 sm:h-9 px-2 sm:px-3 md:px-4 shrink-0"
              >
                <span className="text-[10px] sm:text-xs md:text-sm font-medium">
                  <span className="hidden sm:inline">{room.isPublic ? 'Leave Room' : 'Exit Community'}</span>
                  <span className="sm:hidden">Leave</span>
                </span>
              </Button>
            </div>
          </div>

          {/* Messages wrapper to position the jump-to-bottom button relative to the input form */}
          <div className="flex-1 relative min-h-0 flex flex-col">
            {/* Messages */}
            <div 
              data-lenis-prevent
              ref={messagesScrollRef}
              onScroll={updateMessageScrollState}
              className="flex-1 overflow-y-auto p-2 sm:p-3 md:p-4 space-y-3 sm:space-y-4 relative min-h-0"
              style={room.backgroundImage ? {
                backgroundImage: `url(${room.backgroundImage.url})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
                backgroundAttachment: 'fixed'
              } : undefined}
            >
            {/* Messages content with higher z-index */}
            <div ref={messagesContentRef} className="relative z-10 space-y-3 sm:space-y-4">
            {!hasMessageAccess && (
              <div className="mx-auto max-w-lg rounded-xl border border-border bg-card/90 p-4 text-center shadow-sm">
                <p className="text-sm font-semibold">Join request pending approval</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  You cannot view or send messages in this community until the admin approves your request.
                </p>
              </div>
            )}
            {/* Load More Button */}
            {hasMessageAccess && hasMoreMessages && messages.length >= 50 && (
              <div className="flex justify-center mb-3 sm:mb-4">
                <Button
                  variant="outline"
                  onClick={handleLoadMoreMessages}
                  disabled={loadingMore}
                  className="w-full max-w-xs gap-2 backdrop-blur-sm shadow-md"
                  style={imageColors ? {
                    backgroundColor: `${imageColors.secondary}40`,
                    borderColor: `${imageColors.primary}60`,
                    color: isDarkBackground ? '#F8FAFC' : 'white'
                  } : { backgroundColor: 'hsl(var(--card) / 0.9)' }}
                >
                  {loadingMore ? (
                    <>
                      <div 
                        className="animate-spin rounded-full h-4 w-4 border-b-2"
                        style={imageColors ? { borderBottomColor: imageColors.accent } : { borderBottomColor: 'hsl(var(--primary))' }}
                      ></div>
                      Loading...
                    </>
                  ) : (
                    <>
                      <ArrowUp className="h-4 w-4" />
                      Load Previous Messages
                    </>
                  )}
                </Button>
              </div>
            )}

            {virtualizedMessages.topSpacer > 0 && (
              <div aria-hidden="true" style={{ height: `${virtualizedMessages.topSpacer}px` }} />
            )}

            {virtualizedMessages.items.map(({ message }) => {
                const isOwnMessage = message.userId === user?.uid;
                const isDeleted = message.deletedForEveryone;
                const isOnlyEmoji = isEmojiOnly(message.text);
                const useLightChatText = Boolean(room?.backgroundImage?.url && isDarkBackground);
                const hasImageColorTheme = Boolean(imageColors);
                const hasImageBasedStyling = useLightChatText || hasImageColorTheme;
                const messageAvatarCandidate = message as unknown as Record<string, unknown>;
                const messageAvatarUrl =
                  userAvatarMap[message.userId] ||
                  resolveAvatarUrl(messageAvatarCandidate) ||
                  `https://ui-avatars.com/api/?name=${encodeURIComponent(message.username)}&background=random`;
                
                return (
                  <div
                    key={message.id}
                    data-message-id={message.id}
                    className={`flex touch-pan-y items-start gap-2 rounded-xl transition-shadow duration-300 sm:gap-3 ${
                      isOwnMessage ? 'flex-row-reverse' : ''
                    } ${
                      highlightedMessageId === message.id ? 'ring-2 ring-rose-500/70 ring-offset-2 ring-offset-background' : ''
                    }`}
                    onPointerDown={(event) => handleMessageSwipeStart(event, message)}
                    onPointerMove={handleMessageSwipeMove}
                    onPointerUp={handleMessageSwipeEnd}
                    onPointerCancel={handleMessageSwipeEnd}
                  >
                    <Avatar className="w-6 h-6 sm:w-7 sm:h-7 md:w-8 md:h-8 shrink-0">
                      <AvatarImage 
                        src={messageAvatarUrl}
                        alt={message.username}
                      />
                      <AvatarFallback className="bg-primary text-primary-foreground">
                        {message.username.charAt(0).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className={`flex flex-col ${isOwnMessage ? 'items-end' : 'items-start'} max-w-[85%] sm:max-w-[80%] md:max-w-[70%]`}>
                      <div className="flex items-center gap-1.5 sm:gap-2 mb-0.5 sm:mb-1">
                        <span className={`text-xs sm:text-sm font-medium ${hasImageBasedStyling ? (isOwnMessage ? 'text-blue-100' : 'text-slate-100') : ''}`}>
                          {message.username}
                        </span>
                        <span className={`text-[10px] sm:text-xs ${hasImageBasedStyling ? (isOwnMessage ? 'text-blue-200' : 'text-slate-300') : 'text-muted-foreground'}`}>
                          {formatTime(message.timestamp)}
                        </span>
                      </div>
                      <div className={`group relative flex items-center gap-2 ${isOwnMessage ? 'flex-row-reverse' : ''}`}>
                        {swipingMessageId === message.id && (
                          <div
                            className={`pointer-events-none absolute top-1/2 -translate-y-1/2 rounded-full bg-primary/15 p-2 text-primary ${
                              isOwnMessage ? 'right-full mr-2' : 'left-full ml-2'
                            }`}
                            aria-hidden="true"
                          >
                            <Reply className="h-4 w-4" />
                          </div>
                        )}
                        {/* Inline Edit UI */}
                        {editingMessageId === message.id ? (
                          <div className="flex items-center gap-1.5 sm:gap-2">
                            <Input
                              value={editText}
                              onChange={(e) => setEditText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault();
                                  saveEdit();
                                } else if (e.key === 'Escape') {
                                  cancelEditing();
                                }
                              }}
                              className="w-full min-w-0 sm:min-w-50 bg-card/90 backdrop-blur-sm text-sm"
                              autoFocus
                            />
                            <Button
                              size="sm"
                              onClick={saveEdit}
                              className="h-7 w-7 sm:h-8 sm:w-8 p-0"
                            >
                              <Check className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={cancelEditing}
                              className="h-7 w-7 sm:h-8 sm:w-8 p-0"
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        ) : (
                          <>
                            <div
                              data-message-bubble="true"
                              className={isOnlyEmoji ? 'text-2xl sm:text-3xl md:text-4xl animate-bounce-in transform-gpu' : `transform-gpu rounded-lg px-2.5 py-1.5 sm:px-3 sm:py-2 md:px-4 md:py-2 backdrop-blur-sm shadow-md ${
                                isDeleted 
                                  ? 'bg-muted/70 text-muted-foreground italic'
                                  : hasImageBasedStyling
                                    ? isOwnMessage
                                      ? 'border text-white [text-shadow:0_1px_8px_rgba(0,0,0,0.75)]'
                                      : 'border text-slate-50 [text-shadow:0_1px_8px_rgba(0,0,0,0.65)]'
                                    : isOwnMessage
                                      ? 'bg-primary text-primary-foreground'
                                      : 'bg-muted/90 text-foreground border border-border/60'
                              }`}
                              style={!isDeleted && !isOnlyEmoji && hasImageBasedStyling ? (
                                isOwnMessage
                                  ? {
                                      backgroundColor: 'rgba(30, 58, 138, 0.82)',
                                      borderColor: 'rgba(147, 197, 253, 0.55)',
                                      boxShadow: '0 6px 18px rgba(15, 23, 42, 0.35)'
                                    }
                                  : {
                                      backgroundColor: 'rgba(17, 24, 39, 0.58)',
                                      borderColor: 'rgba(226, 232, 240, 0.32)',
                                      boxShadow: '0 6px 16px rgba(0, 0, 0, 0.28)'
                                    }
                              ) : undefined}
                            >
                              {isDeleted ? (
                                <span className="flex items-center gap-2">
                                  <Trash2 className="h-3 w-3" />
                                  This message was deleted
                                </span>
                              ) : (
                                <>
                                  {message.replyTo && (
                                    <button
                                      type="button"
                                      onClick={() => scrollToMessage(message.replyTo?.id)}
                                      onPointerDown={(event) => event.stopPropagation()}
                                      className="mb-1.5 block w-full min-w-0 cursor-pointer border-l-2 border-current/50 bg-black/10 px-2 py-1 text-left transition-colors hover:bg-black/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current/40"
                                      title="Go to original message"
                                    >
                                      <div className="text-[10px] sm:text-xs font-semibold opacity-80">
                                        {message.replyTo.username}
                                      </div>
                                      <div className="max-w-48 sm:max-w-64 truncate text-[10px] sm:text-xs opacity-75">
                                        {message.replyTo.text}
                                      </div>
                                    </button>
                                  )}

                                  {/* Attachment Rendering */}
                                  {message.attachment && (
                                    <div className="mb-1.5 sm:mb-2">
                                      {message.attachment.type === 'image' ? (
                                        <img 
                                          src={message.attachment.url} 
                                          alt={message.attachment.name}
                                          className="max-w-50 sm:max-w-70 md:max-w-sm max-h-40 sm:max-h-48 md:max-h-64 rounded-lg cursor-pointer hover:opacity-90 transition-opacity w-full object-cover"
                                          onClick={() => window.open(message.attachment!.url, '_blank')}
                                          loading="lazy"
                                        />
                                      ) : message.attachment.type === 'voice' ? (
                                        <div className="flex w-full min-w-0 items-center gap-1.5 sm:gap-2 md:gap-3 bg-black/10 rounded-lg p-1.5 sm:p-2 md:p-3 sm:min-w-55 md:min-w-62.5">
                                          <Mic className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
                                          <audio 
                                            controls 
                                            className="flex-1" 
                                            src={message.attachment.url}
                                            style={{ height: '28px' }}
                                          >
                                            Your browser does not support the audio element.
                                          </audio>
                                          <a 
                                            href={message.attachment.url} 
                                            download={message.attachment.name}
                                            className="shrink-0 hover:opacity-70 transition-opacity p-1"
                                          >
                                            <Download className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                                          </a>
                                        </div>
                                      ) : message.attachment.type === 'video' ? (
                                        <video 
                                          controls 
                                          className="max-w-50 sm:max-w-70 md:max-w-sm max-h-40 sm:max-h-48 md:max-h-64 rounded-lg w-full"
                                          src={message.attachment.url}
                                          controlsList="nodownload"
                                          preload="metadata"
                                          playsInline
                                          onLoadedMetadata={(event) => {
                                            stabilizeVideoDuration(event.currentTarget);
                                          }}
                                        >
                                          Your browser does not support the video element.
                                        </video>
                                      ) : message.attachment.type === 'audio' ? (
                                        <div className="flex w-full min-w-0 flex-col gap-1.5 sm:gap-2 bg-black/10 rounded-lg p-1.5 sm:p-2 md:p-3 sm:min-w-55 md:min-w-62.5">
                                          <div className="flex items-center gap-1.5 sm:gap-2">
                                            <FileText className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
                                            <div className="flex-1 min-w-0">
                                              <div className="text-xs sm:text-sm font-medium truncate">{message.attachment.name}</div>
                                              <div className="text-[10px] sm:text-xs opacity-70">{formatFileSize(message.attachment.size)}</div>
                                            </div>
                                            <a 
                                              href={message.attachment.url} 
                                              download={message.attachment.name}
                                              className="shrink-0 hover:opacity-70 transition-opacity p-1"
                                            >
                                              <Download className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                                            </a>
                                          </div>
                                          <audio 
                                            controls 
                                            className="w-full" 
                                            src={message.attachment.url}
                                            style={{ height: '28px' }}
                                          />
                                        </div>
                                      ) : (
                                        <a 
                                          href={message.attachment.url} 
                                          download={message.attachment.name}
                                          className="flex w-full min-w-0 items-center gap-1.5 sm:gap-2 md:gap-3 bg-black/10 hover:bg-black/20 rounded-lg p-1.5 sm:p-2 md:p-3 transition-colors sm:min-w-55 md:min-w-62.5"
                                        >
                                          <span className="text-xl sm:text-2xl shrink-0">{getFileIcon(message.attachment.mimeType)}</span>
                                          <div className="flex-1 min-w-0">
                                            <div className="text-xs sm:text-sm font-medium truncate">{message.attachment.name}</div>
                                            <div className="text-[10px] sm:text-xs opacity-70">{formatFileSize(message.attachment.size)}</div>
                                          </div>
                                          <Download className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                                        </a>
                                      )}
                                    </div>
                                  )}

                                  {message.text && (
                                    <span className={isOnlyEmoji ? 'inline-block hover:animate-wiggle' : 'text-xs sm:text-sm wrap-break-word'}>
                                      {message.text}
                                    </span>
                                  )}
                                  {message.edited && (
                                    <span className="text-[10px] sm:text-xs ml-1.5 sm:ml-2 opacity-70">(edited)</span>
                                  )}
                                </>
                              )}
                            </div>
                            
                            {/* Delete Menu - Only show for non-deleted messages */}
                            {!isDeleted && (
                              <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                onClick={() => beginReplyToMessage(message)}
                                className="h-6 w-6 p-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 hidden sm:inline-flex"
                                title="Reply"
                                aria-label="Reply"
                              >
                                <Reply className="h-4 w-4" />
                              </Button>
                              <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 w-6 p-0 opacity-100 sm:opacity-0 group-hover:opacity-100 transition-opacity"
                              >
                                <MoreVertical className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align={isOwnMessage ? 'end' : 'start'}>
                              {isOwnMessage && (
                                <DropdownMenuItem
                                  onClick={() => startEditing(message)}
                                  className="cursor-pointer"
                                >
                                  <Pencil className="h-4 w-4 mr-2" />
                                  Edit message
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem
                                onClick={() => handleDeleteForMe(message)}
                                className="text-destructive focus:text-destructive cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4 mr-2" />
                                Delete for me
                              </DropdownMenuItem>
                              {isOwnMessage && (
                                <DropdownMenuItem
                                  onClick={() => openDeleteDialog(message)}
                                  className="text-destructive focus:text-destructive cursor-pointer"
                                >
                                  <Trash2 className="h-4 w-4 mr-2" />
                                  Delete for everyone
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                          </>
                        )}
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

            {virtualizedMessages.bottomSpacer > 0 && (
              <div aria-hidden="true" style={{ height: `${virtualizedMessages.bottomSpacer}px` }} />
            )}
            
            {/* Typing Indicator */}
            {hasMessageAccess && typingUsers.length > 0 && (
              <div 
                className="flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm"
                style={imageColors ? { color: imageColors.primary } : { color: 'hsl(var(--muted-foreground))' }}
              >
                <div className="flex gap-1">
                  <span 
                    className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full animate-bounce" 
                    style={imageColors ? { 
                      backgroundColor: imageColors.primary,
                      animationDelay: '0ms' 
                    } : { 
                      backgroundColor: 'hsl(var(--muted-foreground))',
                      animationDelay: '0ms'  
                    }}
                  ></span>
                  <span 
                    className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full animate-bounce" 
                    style={imageColors ? { 
                      backgroundColor: imageColors.secondary,
                      animationDelay: '150ms' 
                    } : { 
                      backgroundColor: 'hsl(var(--muted-foreground))',
                      animationDelay: '150ms'  
                    }}
                  ></span>
                  <span 
                    className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full animate-bounce" 
                    style={imageColors ? { 
                      backgroundColor: imageColors.accent,
                      animationDelay: '300ms' 
                    } : { 
                      backgroundColor: 'hsl(var(--muted-foreground))',
                      animationDelay: '300ms'  
                    }}
                  ></span>
                </div>
                <span>
                  {typingUsers.length === 1
                    ? `${typingUsers[0].username} is typing...`
                    : typingUsers.length === 2
                    ? `${typingUsers[0].username} and ${typingUsers[1].username} are typing...`
                    : `${typingUsers.length} people are typing...`}
                </span>
              </div>
            )}
            
            <div ref={messagesEndRef} />
            </div>

          </div>

          {showJumpToBottom && (
            <Button
              type="button"
              size="icon"
              onClick={scrollToLatestMessage}
              className="absolute bottom-4 right-4 z-30 h-10 w-10 rounded-full bg-rose-600 text-white shadow-xl ring-1 ring-white/30 transition-transform hover:scale-105 hover:bg-rose-700 sm:bottom-5 sm:right-5 md:right-6"
              aria-label="Jump to latest messages"
              title="Jump to latest messages"
            >
              <ArrowDown className="h-5 w-5" />
            </Button>
          )}
        </div>

        {/* Message Input */}
        <form 
          onSubmit={handleSendMessage} 
          className="border-t p-2 sm:p-3 md:p-4 backdrop-blur-md shadow-sm shrink-0"
          style={imageColors ? {
            backgroundColor: `${imageColors.accent}20`,
            borderTopColor: `${imageColors.primary}40`
          } : { backgroundColor: 'hsl(var(--card) / 0.8)' }}
        >
          {replyingToMessage && (
            <div
              className="mb-2 flex w-full max-w-full min-w-0 items-start justify-between gap-2 overflow-hidden rounded-lg border-l-4 p-2 sm:mb-3 sm:p-3"
              style={imageColors ? {
                backgroundColor: `${imageColors.primary}15`,
                borderLeftColor: imageColors.primary,
              } : {
                backgroundColor: 'hsl(var(--muted))',
                borderLeftColor: 'hsl(var(--primary))',
              }}
            >
              <div className="min-w-0 flex-1 overflow-hidden">
                <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold sm:text-sm">
                  <Reply className="h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 truncate">Replying to {replyingToMessage.username}</span>
                </div>
                <p className="mt-0.5 line-clamp-2 max-w-full break-words text-xs text-muted-foreground sm:text-sm">
                  {replyingToMessage.text || (replyingToMessage.attachment ? replyingToMessage.attachment.name : 'Attachment')}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={cancelReplyToMessage}
                className="h-7 w-7 shrink-0 p-0 text-muted-foreground hover:text-foreground hover:bg-black/10 dark:hover:bg-white/10 rounded-full flex items-center justify-center transition-colors"
                aria-label="Cancel reply"
                title="Cancel reply"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          )}

            {/* Attachment Preview */}
            {(attachmentFile || isRecording) && (
              <div className="mb-2 sm:mb-3 p-2 sm:p-3 rounded-lg border" style={imageColors ? {
                backgroundColor: `${imageColors.primary}15`,
                borderColor: `${imageColors.accent}40`
              } : { backgroundColor: 'hsl(var(--muted))' }}>
                {isRecording ? (
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                    <div className="flex items-center gap-2 sm:gap-3">
                      <div className="relative">
                        <Mic className="h-5 w-5 text-red-500 animate-pulse" />
                        <div className="absolute -top-1 -right-1 w-2 h-2 bg-red-500 rounded-full animate-ping" />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-xs sm:text-sm font-medium">Recording voice message...</span>
                        <span className="text-[10px] sm:text-xs opacity-70">{formatDuration(recordingTime)}</span>
                      </div>
                    </div>
                    <div className="flex gap-1.5 sm:gap-2">
                      <Button type="button" size="sm" variant="outline" onClick={handleStopRecording} className="text-xs">
                        <Pause className="h-3 w-3 sm:h-4 sm:w-4 sm:mr-1" />
                        <span className="hidden sm:inline">Stop</span>
                      </Button>
                      <Button type="button" size="sm" variant="ghost" onClick={handleCancelRecording} className="text-xs">
                        <XCircle className="h-3 w-3 sm:h-4 sm:w-4 sm:mr-1" />
                        <span className="hidden sm:inline">Cancel</span>
                      </Button>
                    </div>
                  </div>
                ) : attachmentFile && (
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                      {attachmentPreview ? (
                        <img src={attachmentPreview} alt="Preview" className="w-12 h-12 object-cover rounded" loading="lazy" />
                      ) : (
                        <div className="text-2xl">{getFileIcon(attachmentFile.type)}</div>
                      )}
                      <div className="flex flex-col min-w-0 flex-1">
                        <span className="text-xs sm:text-sm font-medium truncate">{attachmentFile.name}</span>
                        <span className="text-[10px] sm:text-xs opacity-70">{formatFileSize(attachmentFile.size)}</span>
                        {attachmentFile.type.startsWith('video/') && videoSizeComparison && (
                          <span className="text-[10px] sm:text-xs text-emerald-600 dark:text-emerald-400">
                            {formatFileSize(videoSizeComparison.originalBytes)} -&gt; {formatFileSize(videoSizeComparison.processedBytes)}
                            {' '}
                            ({Math.max(0, Math.round(((videoSizeComparison.originalBytes - videoSizeComparison.processedBytes) / Math.max(1, videoSizeComparison.originalBytes)) * 100))}% smaller)
                          </span>
                        )}
                      </div>
                    </div>
                    <Button type="button" size="sm" variant="ghost" onClick={handleClearAttachment} className="shrink-0">
                      <XCircle className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                    </Button>
                  </div>
                )}
              </div>
            )}

            {showMentionSuggestions && (
              <div className="mb-2 sm:mb-3 overflow-hidden rounded-lg border border-slate-300 bg-white text-slate-950 shadow-2xl ring-1 ring-black/10 dark:border-slate-700 dark:bg-[#020617] dark:text-slate-50">
                <div
                  data-lenis-prevent
                  className="max-h-48 overflow-y-auto overscroll-contain py-1 [scrollbar-gutter:stable] touch-pan-y"
                  onWheel={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    event.currentTarget.scrollTop += event.deltaY;
                  }}
                  onTouchStart={(event) => {
                    mentionListTouchYRef.current = event.touches[0]?.clientY ?? null;
                  }}
                  onTouchMove={(event) => {
                    const previousY = mentionListTouchYRef.current;
                    const nextY = event.touches[0]?.clientY ?? null;
                    if (previousY === null || nextY === null) return;

                    event.preventDefault();
                    event.stopPropagation();
                    event.currentTarget.scrollTop += previousY - nextY;
                    mentionListTouchYRef.current = nextY;
                  }}
                  onTouchEnd={() => {
                    mentionListTouchYRef.current = null;
                  }}
                  onTouchCancel={() => {
                    mentionListTouchYRef.current = null;
                  }}
                >
                  {mentionSuggestions.map((member, index) => {
                    const memberAvatar = resolveAvatarUrl(member as unknown as Record<string, unknown>);
                    const fullName = `${member.firstName || ''} ${member.lastName || ''}`.trim();
                    const subtitle = member.username || member.email || member.role;
                    const isSelected = index === selectedMentionIndex;

                    return (
                      <button
                        key={member.id}
                        type="button"
                        onMouseDown={(event) => {
                          event.preventDefault();
                        }}
                        onClick={() => {
                          insertMention(member);
                        }}
                        onMouseEnter={() => setSelectedMentionIndex(index)}
                        className={`flex w-full items-center gap-2 px-3 py-2 text-left transition-colors ${
                          isSelected
                            ? 'bg-rose-100 text-slate-950 dark:bg-slate-800 dark:text-slate-50'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-900'
                        }`}
                      >
                        <Avatar className="h-7 w-7 shrink-0">
                          <AvatarImage src={memberAvatar || undefined} alt={member.displayName} />
                          <AvatarFallback className="text-xs">
                            {(member.displayName || member.username || '?').charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">
                            {fullName || member.displayName}
                          </span>
                          <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                            {subtitle}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                onChange={handleFileSelect}
                className="hidden"
                accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.zip,.rar"
              />
              <div className="flex min-w-0 flex-1 items-end gap-1 rounded-[1.65rem] border border-border/70 bg-background/95 px-2 py-1.5 shadow-inner dark:bg-slate-900/95">
                <Popover open={emojiPickerOpen} onOpenChange={setEmojiPickerOpen}>
                  <PopoverTrigger asChild>
                    <Button type="button" variant="ghost" size="icon" className="mb-0.5 h-9 w-9 shrink-0 rounded-full">
                      <SmilePlus className="h-5 w-5 text-muted-foreground" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-[min(92vw,25rem)] overflow-hidden p-4" align="start">
                    <div className="space-y-3 overflow-hidden">
                      <p className="text-sm font-medium">Pick an emoji</p>
                      <div className="grid max-h-64 grid-cols-[repeat(auto-fit,minmax(2.25rem,1fr))] gap-2 overflow-y-auto overflow-x-hidden overscroll-contain pr-1">
                        {EMOJI_LIST.map((emoji, index) => (
                          <button
                            key={index}
                            type="button"
                            onClick={() => insertEmoji(emoji)}
                            className="flex h-9 w-9 items-center justify-center rounded-md text-2xl transition-transform hover:scale-110 hover:bg-accent hover:animate-wiggle"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    </div>
                  </PopoverContent>
                </Popover>

                <Textarea
                  ref={messageInputRef}
                  value={newMessage}
                  onChange={handleMessageInputChange}
                  onKeyDown={handleMessageInputKeyDown}
                  onClick={(e) => updateMentionState(e.currentTarget.value, e.currentTarget.selectionStart)}
                  onInput={(e) => resizeMessageInput(e.currentTarget)}
                  onWheel={(event) => {
                    if (event.currentTarget.scrollHeight > event.currentTarget.clientHeight) {
                      event.preventDefault();
                      event.stopPropagation();
                      event.currentTarget.scrollTop += event.deltaY;
                    }
                  }}
                  onTouchStart={(event) => {
                    messageInputTouchYRef.current = event.touches[0]?.clientY ?? null;
                  }}
                  onTouchMove={(event) => {
                    if (event.currentTarget.scrollHeight > event.currentTarget.clientHeight) {
                      const previousY = messageInputTouchYRef.current;
                      const nextY = event.touches[0]?.clientY ?? null;
                      if (previousY === null || nextY === null) return;
                      event.preventDefault();
                      event.stopPropagation();
                      event.currentTarget.scrollTop += previousY - nextY;
                      messageInputTouchYRef.current = nextY;
                    }
                  }}
                  onTouchEnd={() => {
                    messageInputTouchYRef.current = null;
                  }}
                  onTouchCancel={() => {
                    messageInputTouchYRef.current = null;
                  }}
                  onBlur={() => {
                    window.setTimeout(() => {
                      setMentionStartIndex(null);
                      setMentionQuery('');
                      setSelectedMentionIndex(0);
                    }, 120);
                  }}
                  placeholder={hasMessageAccess ? 'Type a message...' : 'Waiting for admin approval...'}
                  disabled={!hasMessageAccess}
                  rows={1}
                  data-lenis-prevent
                  className="min-h-11 max-h-32 min-w-0 flex-1 resize-none border-0 bg-transparent px-1 py-2.5 text-sm leading-5 shadow-none outline-none ring-0 focus-visible:ring-0 focus-visible:ring-offset-0 sm:text-base"
                />

                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={!hasMessageAccess || isRecording || uploadingAttachment}
                  className="mb-0.5 h-9 w-9 shrink-0 rounded-full"
                >
                  <Paperclip className="h-5 w-5 text-muted-foreground" />
                </Button>
              </div>
              <Button 
                type={(newMessage.trim() || attachmentFile) ? 'submit' : 'button'}
                onClick={() => {
                  if (!newMessage.trim() && !attachmentFile) {
                    if (isRecording) {
                      handleStopRecording();
                    } else {
                      handleStartRecording();
                    }
                  }
                }}
                disabled={!hasMessageAccess || uploadingAttachment}
                className={`h-11 w-11 shrink-0 rounded-full p-0 shadow-lg transition-all ${
                  newMessage.trim() || attachmentFile
                    ? 'bg-rose-600 text-white hover:bg-rose-700'
                    : isRecording
                      ? 'bg-red-600 text-white hover:bg-red-700'
                      : 'bg-emerald-500 text-white hover:bg-emerald-600'
                }`}
                style={imageColors ? {
                  background: `linear-gradient(135deg, ${imageColors.primary} 0%, ${imageColors.accent} 100%)`,
                  color: 'white'
                } : undefined}
              >
                {newMessage.trim() || attachmentFile ? <ArrowUp className="h-5 w-5" /> : <Mic className={`h-5 w-5 ${isRecording ? 'animate-pulse' : ''}`} />}
              </Button>
            </div>

            {!hasMessageAccess && !room.isPublic && (
              <p className="mt-2 text-[11px] sm:text-xs text-muted-foreground">
                Access is granted only after the admin approves your join request.
              </p>
            )}

            {room.isPublic && (
              <p className="mt-2 max-w-full break-words text-[11px] text-amber-700 dark:text-amber-400 sm:text-xs">
                Public room rules: no phone/email/links. Image limit per day - Free: 5, Trial/Monthly Paid: 50, Yearly Paid: 200. Images are compressed and capped at 1MB.
              </p>
            )}
          </form>
        </div>
      </div>
    </>
  );
};

export default memo(ChatRoom);
