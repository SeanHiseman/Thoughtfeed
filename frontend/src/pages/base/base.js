import api from "../../api";
import { AuthContext } from "../../components/authContext";
import Cropper from "react-easy-crop";
import { Crown } from 'lucide-react';
import DeepFeedItem from "../../components/channels/deepFeedItem";
import { DndContext, PointerSensor, pointerWithin, rectIntersection, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import { FaArrowRight, FaCog, FaFileUpload, FaMicrophone, FaMinus, FaPaperclip, FaPlus, FaPlusCircle, FaSignInAlt, FaStop, FaTimes } from "react-icons/fa";
import { FcGoogle } from 'react-icons/fc';
import FeedItem from "../../components/channels/feedItem";
import GetCroppedImg from "../../functions/getCroppedImg";
import InputModal from "../../components/modals/inputModal";
import CreateSubjectModal from "../../components/modals/createSubjectModal";
import MembershipModal from "../../components/modals/membershipModal";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { MagnifyingGlassIcon } from "@radix-ui/react-icons";
import SwipeableAside from "../../components/swipeableAside";
import { ThemeContext } from "../../themeProvider";
import { Tooltip } from "react-tooltip";
import { UnreadContext } from "../../components/messages/unreadContext";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { ValidateTextInput } from "../../functions/validateTextInput";
import "../../css/baseLayout.css";
import "../../css/basicStyles.css";
import "../../css/contentFeed.css";
import "../../css/contentForm.css";
import "../../css/feed.css";
import "../../css/membership.css";
import "../../css/messages.css";
import "../../css/output.css";

const DEFAULT_LESSON_SETTINGS = { difficulty: 'Intermediate', lessonLength: 'Medium', sectionLength: 'Medium', courseLength: 'Medium', tone: 'Formal', includeQuiz: true, includeWritten: true, includeImages: true, includeCharts: true, includeVideo: true, includeInteractive: true };

const getLessonSettings = () => {
	try {
		const user = JSON.parse(localStorage.getItem("user"));
		return user?.lesson_settings || DEFAULT_LESSON_SETTINGS;
	} catch { return DEFAULT_LESSON_SETTINGS; }
};

const BaseLayout = () => {
	const [activeDragItem, setActiveDragItem] = useState(null);
	const [activeId, setActiveId] = useState(null);
	const [asideErrorMessage, setAsideErrorMessage] = useState("");
	const [crop, setCrop] = useState({ x: 0, y: 0 });
	const [croppedAreaPixels, setCroppedAreaPixels] = useState(null);
	const [currentQuery, setCurrentQuery] = useState("");
	const [deepFeedCallbacks, setDeepFeedCallbacks] = useState({});
	const [deepFeeds, setDeepFeeds] = useState([]);
	const [desk, setDesk] = useState({ left: false, right: false });
    const [dragged, setDragged] = useState(false);
	const [dragType, setDragType] = useState(null);
	const [feed, setFeed] = useState([]);
	const feedContainerRef = useRef(null);
    const [feedLimitReached, setFeedLimitReached] = useState(false);
	const [feedName, setFeedName] = useState("");
	const [feedPhotoFile, setFeedPhotoFile] = useState(null);
	const [feedType, setFeedType] = useState("public");
	const [feeds, setFeeds] = useState([]);
	const [headerErrorMessage, setHeaderErrorMessage] = useState("");
	const [imageSrc, setImageSrc] = useState(null);
    const [isFeedNameValid, setIsFeedNameValid] = useState(true);
    const [isLinkedInInApp, setIsLinkedInInApp] = useState(false);
    const location = useLocation();
	const [mobileOpen, setMobileOpen] = useState(null);
    const [nameModalOpen, setNameModalOpen] = useState(false);
    const navigate = useNavigate();
    const [pendingDeepFeed, setPendingDeepFeed] = useState(null);
	const [showForm, setShowForm] = useState(false);
	const [zoom, setZoom] = useState(1);
	const { isAuthenticated, user, viewer } = useContext(AuthContext);
	const { setTheme } = useContext(ThemeContext);
	const { state } = useContext(UnreadContext);
	const hasMembership = user?.has_membership;
	const MAX_FILE_SIZE = hasMembership ? 500 * 1024 * 1024 : 5 * 1024 * 1024;
    const sensors = useSensors(
        useSensor(PointerSensor, {
            activationConstraint: { distance: 8 }
        }),
        useSensor(TouchSensor, {
            activationConstraint: {
                delay: 250,
                tolerance: 5
            }
        })
    );

	// Learn input state
	const [learnPrompt, setLearnPrompt] = useState('');
	const [learnLoading, setLearnLoading] = useState(false);
	const [learnError, setLearnError] = useState('');
	const [learnFile, setLearnFile] = useState(null);
	const [isRecording, setIsRecording] = useState(false);
	const learnRef = useRef(null);
	const learnFileRef = useRef(null);
	const mediaRecorderRef = useRef(null);
	const audioChunksRef = useRef([]);

	// Create Subject modal state
	const [showCreateSubjectModal, setShowCreateSubjectModal] = useState(false);
	const [showAttachMembershipModal, setShowAttachMembershipModal] = useState(false);
	const [membershipModalMessage, setMembershipModalMessage] = useState('');
	const showMembershipModal = (message) => { setMembershipModalMessage(message); setShowAttachMembershipModal(true); };
	const [subjectDesc, setSubjectDesc] = useState('');
	const [topicMode, setTopicMode] = useState('auto');
	const [manualTopics, setManualTopics] = useState(['']);
	const [subjectAttachment, setSubjectAttachment] = useState(null);
	const subjectAttachRef = useRef(null);
	const [createSubjectLoading, setCreateSubjectLoading] = useState(false);
	const [createSubjectError, setCreateSubjectError] = useState('');

	// Lesson settings state
	const [lessonSettings, setLessonSettings] = useState(getLessonSettings);
	const [showSettings, setShowSettings] = useState(false);
	const [showContentTypes, setShowContentTypes] = useState(false);
	const settingsRef = useRef(null);

    useEffect(() => {
		const userAgent = navigator.userAgent || '';
		if (/LinkedIn/i.test(userAgent)) {
			setIsLinkedInInApp(true);
		}
	}, []);

	// Close settings dropdown when clicking outside (but not when a modal is open)
	useEffect(() => {
		const handleClickOutside = (e) => {
			if (showAttachMembershipModal) return;
			if (settingsRef.current && !settingsRef.current.contains(e.target)) {
				setShowSettings(false);
				setShowContentTypes(false);
			}
		};
		if (showSettings) document.addEventListener('mousedown', handleClickOutside);
		return () => document.removeEventListener('mousedown', handleClickOutside);
	}, [showSettings, showAttachMembershipModal]);

	// Auto-resize learn textarea
	useEffect(() => {
		if (learnRef.current) {
			learnRef.current.style.height = 'auto';
			learnRef.current.style.height = learnRef.current.scrollHeight + 'px';
		}
	}, [learnPrompt]);

	// Sync lesson settings from localStorage when user changes
	useEffect(() => {
		setLessonSettings(getLessonSettings());
	}, [user]);

	const updateLessonSetting = (key, value) => {
		const updated = { ...lessonSettings, [key]: value };
		setLessonSettings(updated);
		// Update localStorage
		try {
			const stored = JSON.parse(localStorage.getItem("user")) || {};
			stored.lesson_settings = updated;
			localStorage.setItem("user", JSON.stringify(stored));
		} catch {}
		// Persist to DB (fire and forget)
		api.post('/change_lesson_settings', { lessonSettings: updated }).catch(() => {});
	};

	const handleLearnSubmit = async (e) => {
		e.preventDefault();
		if (!learnPrompt.trim() || learnLoading) return;
		if (!isAuthenticated) {
			navigate('/login', { state: { from: location.pathname } });
			return;
		}
		setLearnLoading(true);
		setLearnError('');
		try {
			const feedId = viewer?.feed_id;
			let channelId = null;
			try {
				const cached = localStorage.getItem(`feedChannels_${feedId}`);
				const channelList = cached ? (JSON.parse(cached).channels || JSON.parse(cached)) : [];
				// Post to the active topic if the user is browsing their own feed, otherwise Main
				const pathParts = location.pathname.split('/');
				const isOwnFeedPath = pathParts[1] === 'u' && pathParts[2] === viewer?.feed_name;
				const activeChannelName = isOwnFeedPath ? (pathParts[3] || 'Main') : 'Main';
				const found = channelList.find(c => c?.channel_name === activeChannelName);
				channelId = found?.channel_id || channelList.find(c => c?.channel_name === 'Main')?.channel_id || null;
			} catch {}

			let data;
			const isCourse = !!lessonSettings.courseLength;
			const reqTimeout = isCourse ? 310000 : 180000;
			if (learnFile) {
				const form = new FormData();
				form.append('prompt', learnPrompt.trim());
				form.append('difficulty', lessonSettings.difficulty);
				form.append('lessonLength', lessonSettings.lessonLength);
				form.append('sectionLength', lessonSettings.sectionLength);
				form.append('courseLength', lessonSettings.courseLength);
				form.append('includeQuiz', lessonSettings.includeQuiz);
				form.append('includeWritten', lessonSettings.includeWritten);
				form.append('tone', lessonSettings.tone ?? 'Formal');
				form.append('includeImages', lessonSettings.includeImages ?? true);
				form.append('includeCharts', lessonSettings.includeCharts ?? true);
				form.append('includeVideo', lessonSettings.includeVideo ?? true);
				form.append('includeInteractive', lessonSettings.includeInteractive ?? true);
				form.append('feed_id', feedId);
				form.append('channel_id', channelId);
				form.append('attachment', learnFile);
				({ data } = await api.post('/generate_lesson', form, {
					headers: { 'Content-Type': 'multipart/form-data' },
					timeout: reqTimeout
				}));
			} else {
				({ data } = await api.post('/generate_lesson', {
					prompt: learnPrompt.trim(),
					difficulty: lessonSettings.difficulty,
					lessonLength: lessonSettings.lessonLength,
					sectionLength: lessonSettings.sectionLength,
					courseLength: lessonSettings.courseLength,
					tone: lessonSettings.tone ?? 'Formal',
					includeQuiz: lessonSettings.includeQuiz,
					includeWritten: lessonSettings.includeWritten,
					includeImages: lessonSettings.includeImages ?? true,
					includeCharts: lessonSettings.includeCharts ?? true,
					includeVideo: lessonSettings.includeVideo ?? true,
					includeInteractive: lessonSettings.includeInteractive ?? true,
					feed_id: feedId,
					channel_id: channelId
				}, { timeout: reqTimeout }));
			}

			if (data.success) {
				setLearnPrompt('');
				setLearnFile(null);
				const fName = data.feed_name || feed?.feed_name;
				const cName = data.channel_name || 'Main';
				if (data.is_subject && data.feed_id) {
					const cached = JSON.parse(localStorage.getItem('followedFeeds') || '[]');
					if (!cached.some(f => f.feed_id === data.feed_id)) {
						cached.push({ feed_id: data.feed_id, feed_name: fName, feed_photo: data.feed_photo || null, link_type: 'g' });
						localStorage.setItem('followedFeeds', JSON.stringify(cached));
					}
					updateFeeds();
				}
				// Build minimal post object and insert into cached lessons feed
				const newPost = {
					post_id: data.post_id,
					title: data.title || learnPrompt.trim(),
					is_lesson: true,
					is_private: false,
					parent_id: null,
					poster_id: data.poster_id || viewer?.feed_id,
					created_at: new Date().toISOString(),
					upvotes: 0,
					downvotes: 0,
					views: 0,
					replies: 0,
					poster: {
						feed_id: viewer?.feed_id,
						feed_name: viewer?.feed_name,
						feed_photo: viewer?.feed_photo || null
					},
					parentChannel: {
						channel_id: data.channel_id,
						channel_name: cName,
						feed: {
							feed_id: data.feed_id,
							feed_name: fName,
							feed_photo: data.feed_photo || null,
							is_group: data.is_subject || false
						}
					}
				};
				const cachedPosts = JSON.parse(localStorage.getItem('lessonsFeedPosts') || '[]');
				const lastViewedIndex = parseInt(localStorage.getItem('lessonsLastViewedIndex') || '-1', 10);
				const insertIndex = Math.min(lastViewedIndex + 1, cachedPosts.length);
				cachedPosts.splice(insertIndex, 0, newPost);
				localStorage.setItem('lessonsFeedPosts', JSON.stringify(cachedPosts));
				navigate('/lessons', { state: { newLessonIndex: insertIndex } });
			} else {
				setLearnError(data.error || 'Failed to generate lesson');
			}
		} catch (err) {
			setLearnError(err.response?.data?.error || 'Failed to generate. Please try again.');
		} finally {
			setLearnLoading(false);
		}
	};

	const [isTranscribing, setIsTranscribing] = useState(false);

	const toggleVoiceRecording = async () => {
		if (isRecording) {
			mediaRecorderRef.current?.stop();
			return;
		}
		setLearnError('');
		try {
			const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
			const mediaRecorder = new MediaRecorder(stream);
			mediaRecorderRef.current = mediaRecorder;
			audioChunksRef.current = [];
			mediaRecorder.ondataavailable = (e) => {
				if (e.data.size > 0) audioChunksRef.current.push(e.data);
			};
			mediaRecorder.onstop = async () => {
				stream.getTracks().forEach(t => t.stop());
				setIsRecording(false);
				const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
				if (blob.size < 1000) return;
				setIsTranscribing(true);
				const form = new FormData();
				form.append('audio', blob, 'recording.webm');
				try {
					const { data } = await api.post('/transcribe_voice', form, {
						headers: { 'Content-Type': 'multipart/form-data' }
					});
					if (data.success && data.transcription) {
						setLearnPrompt(prev => {
							const trimmed = prev.trim();
							return trimmed ? `${trimmed} ${data.transcription}` : data.transcription;
						});
					} else {
						setLearnError('Could not transcribe audio');
						setTimeout(() => setLearnError(''), 3000);
					}
				} catch {
					setLearnError('Failed to transcribe audio');
					setTimeout(() => setLearnError(''), 3000);
				} finally {
					setIsTranscribing(false);
				}
			};
			mediaRecorder.start();
			setIsRecording(true);
		} catch {
			setLearnError('Microphone access denied');
			setTimeout(() => setLearnError(''), 3000);
		}
	};

    const isMobile = () => window.matchMedia("(max-width:768px)").matches;

    const toggleLeft = () => {
        if (isMobile()) setMobileOpen(mobileOpen === "left" ? null : "left");
        else setDesk(d => ({ ...d, left: !d.left }));
    };

    const toggleRight = () => {
        if (isMobile()) setMobileOpen(mobileOpen === "right" ? null : "right");
        else setDesk(d => ({ ...d, right: !d.right }));
    };

    const closeDrawers = () => setMobileOpen(null);

    const contentClasses = [
        "content",
        desk.left ? "hide-left" : "",
        desk.right ? "hide-right" : "",
        isMobile() && mobileOpen === "left" ? "shift-right" : ""
    ].filter(Boolean).join(" ");

    const leftClasses = [
        "left-aside",
        desk.left ? "collapsed" : "",
        isMobile() && mobileOpen === "left" ? "open" : ""
    ].filter(Boolean).join(" ");

    const rightClasses = [
        "right-aside",
        desk.right ? "collapsed" : "",
        isMobile() && mobileOpen === "right" ? "open" : ""
    ].filter(Boolean).join(" ");

    const customCollisionDetection = useCallback((args) => {
        const pointerCollisions = pointerWithin(args);
        if (pointerCollisions.length > 0) {
            return pointerCollisions;
        }
        return rectIntersection(args);
    }, []);

    const dragStart = event => {
        setDragged(true);
        const { active } = event;
        const activeId = active.id;
        const dragData = active.data.current;
        let dragType = "feed";
        let dragItem = null;
        let feedId;
        if (activeId.startsWith('df-')) {
            const parts = activeId.split('-');
            feedId = parts[parts.length - 1];
            dragType = "feedInDeepFeed";
        } else if (activeId.startsWith('sidebar-feed-')) {
            feedId = activeId.replace('sidebar-feed-', '');
            dragType = "feed";
        } else {
            feedId = activeId;
        }
        if (dragData?.parentDeepFeedId && dragType !== "blueskyFollowInDeepFeed" && dragType !== "mastodonFollowInDeepFeed") {
            dragType = "feedInDeepFeed";
            dragItem = {
                feed: dragData.feed,
                parentDeepFeedId: dragData.parentDeepFeedId
            };
        }
        else if (dragType === "feed") {
            dragItem = feeds.find(f => f.feed_id.toString() === feedId);
        }
        setDragType(dragType);
        setActiveDragItem(dragItem);
        setActiveId(activeId);
    };

    const dragEnd = async event => {
        const { active, over } = event;
        const activeId = active.id;
        const overId = over.id;
        const overData = over.data.current;
        let targetFeedId;
        let targetBlueskyDid;
        let targetMastodonDid;
        if (overId.toString().startsWith('sidebar-feed-')) {
            targetFeedId = overId.toString().replace('sidebar-feed-', '');
        } else if (overId.toString().startsWith('sidebar-bluesky-')) {
            targetBlueskyDid = overId.toString().replace('sidebar-bluesky-', '');
        } else if (overId.toString().startsWith('sidebar-mastodon-')) {
            targetMastodonDid = overId.toString().replace('sidebar-mastodon-', '');
        } else if (overId.toString().includes('-feed-')) {
            const parts = overId.toString().split('-');
            targetFeedId = parts[parts.length - 1];
        } else if (overId.toString().includes('-bluesky-')) {
            const parts = overId.toString().split('-');
            targetBlueskyDid = parts[parts.length - 1];
        } else if (overId.toString().includes('-mastodon-')) {
            const parts = overId.toString().split('-');
            targetMastodonDid = parts[parts.length - 1];
        }
        const isOverDeepFeed = (overId.toString().startsWith('df-') && !overId.toString().includes('-feed-') && !overId.toString().includes('-bluesky-') && !overId.toString().includes('-mastodon-'))
            || overData?.type === 'deepFeed';
        let targetDeepFeedId;
        if (isOverDeepFeed) {
            if (overData?.deepFeedId) {
                targetDeepFeedId = overData.deepFeedId;
            } else if (overId.toString().startsWith('df-')) {
                targetDeepFeedId = overId.toString().replace('df-', '');
            }
        }
        if (activeId === overId) {
            resetDragState();
            return;
        }
        try {
            if (dragType === "feed" && isOverDeepFeed && targetDeepFeedId) {
                const sourceFeed = activeDragItem;
                if (sourceFeed) {
                    let cachedContents = JSON.parse(
                        localStorage.getItem(`deepFeedContents_${targetDeepFeedId}`)
                    ) || [];
                    if (cachedContents.length === 0) {
                        try {
                            const { data } = await api.get(`/deep_feed_contents/${targetDeepFeedId}`);
                            cachedContents = data?.contents || [];
                            localStorage.setItem(
                                `deepFeedContents_${targetDeepFeedId}`,
                                JSON.stringify(cachedContents)
                            );
                        } catch (fetchError) {
                            console.error("Error fetching deep feed contents:", fetchError);
                        }
                    }
                    const alreadyExists = cachedContents.some(
                        item => item?.feed?.feed_id === sourceFeed?.feed_id
                    );
                    if (alreadyExists) {
                        setAsideErrorMessage("This feed is already in the combined feed");
                        setTimeout(() => setAsideErrorMessage(""), 5000);
                        resetDragState();
                        return;
                    }
                    const payload = {
                        deepFeedId: targetDeepFeedId,
                        feedId: sourceFeed?.feed_id
                    };
                    const { data } = await api.post("/add_to_deep_feed", payload);
                    if (data.success && deepFeedCallbacks[targetDeepFeedId]) {
                        deepFeedCallbacks[targetDeepFeedId]({ type: "UPDATE_CONTENTS" });
                    }
                    window.dispatchEvent(new CustomEvent('deepFeedUpdated', {
                        detail: { deepFeedId: targetDeepFeedId }
                    }));
                }
            }
            else if (dragType === "feed" && !isOverDeepFeed && targetFeedId) {
                const storedDeepFeeds = JSON.parse(localStorage.getItem("deepFeeds") || "[]");
                if (storedDeepFeeds.length === (hasMembership ? 500 : 5)) {
                    setFeedLimitReached(true);
                    setTimeout(() => setFeedLimitReached(false), 20000);
                } else {
                    const sourceFeed = activeDragItem;
                    const targetFeed = feeds.find(f => f?.feed_id.toString() === targetFeedId);
                    if (sourceFeed && targetFeed && sourceFeed?.feed_id !== targetFeed?.feed_id) {
                        setPendingDeepFeed({ sourceFeed, targetFeed });
                        setNameModalOpen(true);
                    }
                }
            }
            setTimeout(() => setDragged(false), 0);
            } catch (error) {
                setAsideErrorMessage(error.response?.data?.message || "Error in drag operation");
                setTimeout(() => setAsideErrorMessage(""), 5000);
            }
        setTimeout(() => setDragged(false), 0);
        resetDragState();
    };

	const handleGoogleLogin = () => {
		localStorage.setItem('authRedirectPath', location.pathname);
		const googleAuthUrl = `${window.location.origin}/api/auth/google`;
		const isLinkedInInApp = /LinkedIn/i.test(navigator.userAgent || '');
		if (isLinkedInInApp) {
			window.open(googleAuthUrl, '_blank', 'noopener,noreferrer');
		} else {
			window.location.href = googleAuthUrl;
		}
	};

    const nameModalConfirm = async (deepFeedName) => {
        if (!pendingDeepFeed) return;
        const { sourceFeed, targetFeed } = pendingDeepFeed;
        try {
            const feedsToInclude = [];
            if (sourceFeed) feedsToInclude.push(sourceFeed.feed_id);
            if (targetFeed) feedsToInclude.push(targetFeed.feed_id);
            const payload = {
                viewerId: viewer?.feed_id,
                deepFeedName,
                feedsToInclude: feedsToInclude.length > 0 ? feedsToInclude : undefined,
            };
            const { data } = await api.post("/create_deep_feed", payload);
            if (data.success && data?.deepFeed) {
                const feedsArray = [];
                if (data.feedsToInclude) {
                    data.feedsToInclude.forEach(id => {
                        const feed = feeds.find(f => f?.feed_id === id);
                        if (feed) feedsArray.push({ feed });
                    });
                }
                const newDeepFeed = {
                    ...data.deepFeed,
                    feeds: feedsArray
                };
                const storedDeepFeeds = JSON.parse(localStorage.getItem("deepFeeds") || "[]");
                storedDeepFeeds.push(newDeepFeed);
                localStorage.setItem("deepFeeds", JSON.stringify(storedDeepFeeds));
                updateFeeds();
            }
        } catch (error) {
            setAsideErrorMessage(error.response?.data?.message || "Error creating deep feed");
            setTimeout(() => setAsideErrorMessage(""), 5000);
        }
        setNameModalOpen(false);
        setPendingDeepFeed(null);
    };

    const nameModalCancel = () => {
        setNameModalOpen(false);
        setPendingDeepFeed(null);
    };

    const resetDragState = () => {
        setActiveId(null);
        setActiveDragItem(null);
        setDragType(null);
    };

    useEffect(() => {
        const params = new URLSearchParams(location.search);
        if (params.get('error') === 'auth_failed') {
            setAsideErrorMessage('Google authentication failed. Please try again.');
        }
    }, [location]);

    useEffect(() => {
        if (!isAuthenticated || !viewer?.feed_id) {
            return;
        }
        (async () => {
            try {
                const userFeed = JSON.parse(localStorage.getItem("user")) || [];
                setFeed(userFeed);
                const storedFeeds = JSON.parse(localStorage.getItem("followedFeeds")) || [];
                setFeeds(storedFeeds.sort((a, b) =>
                    a?.feed_name?.localeCompare(b?.feed_name)
                ));
                const storedDeepFeeds = JSON.parse(localStorage.getItem("deepFeeds")) || [];
                setDeepFeeds(storedDeepFeeds);
            }
            catch (error) {
                setDeepFeeds([]);
                setFeeds([]);
            }
        })();
    }, [isAuthenticated, viewer?.feed_id]);

    const registerFeedCallback = useCallback((deepFeedId, callback) => {
        setDeepFeedCallbacks(prev => ({ ...prev, [deepFeedId]: callback }));
    }, []);

    const createFeed = async event => {
        if (!isAuthenticated) {
            return;
        }
        try {
            event.preventDefault();
            if (!feedName) {
                setAsideErrorMessage("Feed needs a name");
                return;
            }
            const form = new FormData();
            form.append("feedName", feedName);
            form.append("type", feedType);
            form.append("isGroup", true);
            form.append("feedOwner", user?.user_id);
            form.append("viewerFeedId", viewer?.feed_id);
            if (imageSrc && croppedAreaPixels) {
                try {
                    const blob = await GetCroppedImg(imageSrc, croppedAreaPixels);
                    form.append("new_feed_photo", blob, "cropped.jpg");
                }
                catch (error) {
                    setAsideErrorMessage("Failed to crop image");
                    return;
                }
            }
            else if (feedPhotoFile) {
                form.append("new_feed_photo", feedPhotoFile);
            }
            const response = await api.post("/create_feed", form, {
                headers: { "Content-Type": "multipart/form-data" }
            });
            if (response.data?.success) {
                const created = response.data?.feed;
                const newFeed = {
                    feed_id: created?.feed_id,
                    feed_name: created?.feed_name,
                    feed_photo: created?.feed_photo,
                    link_type: "g"
                };
                const followedFeeds = JSON.parse(localStorage.getItem("followedFeeds") || "[]");
                const updated = [...followedFeeds, newFeed];
                localStorage.setItem("followedFeeds", JSON.stringify(updated));
                updateFeeds();
                setFeedName("");
                setShowForm(false);
                setFeedPhotoFile(null);
                setImageSrc(null);
                setCrop({ x: 0, y: 0 });
                setZoom(1);
                setCroppedAreaPixels(null);
                navigate(`/g/${created?.feed_name}`);
            }
        }
        catch (error) {
            if (error.response?.status === 413) {
                setAsideErrorMessage(
                    (error.response?.data?.message || "File too large") +
                    (!user?.has_membership ? ". Get membership for more" : "")
                );
                setTimeout(() => setAsideErrorMessage(""), 10000);
            }
            else {
                setAsideErrorMessage(error.response?.data?.message || "Error creating feed");
                setTimeout(() => setAsideErrorMessage(""), 5000);
            }
        }
    };

    const handleFileChange = event => {
        const file = event.target.files[0];
        if (file) {
            const allowedTypes = ['image/jpeg','image/png','image/webp','image/heic','image/heif'];
            if (!allowedTypes.includes(file.type)) {
                setAsideErrorMessage('Please upload a valid image file (JPEG, PNG, GIF, WebP, or BMP)');
                event.target.value = '';
                return;
            }
            if (file.size > MAX_FILE_SIZE) {
                setAsideErrorMessage(
                    hasMembership
                        ? `File exceeds your max size limit of 100MB.`
                        : `File exceeds your max size limit of 1MB. Get membership for more.`
                );
                return;
            }
            setFeedPhotoFile(file);
            const reader = new FileReader();
            reader.onload = () => setImageSrc(reader.result);
            reader.readAsDataURL(file);
            setAsideErrorMessage("");
        }
    };

    const onCropComplete = useCallback((_, croppedPixels) => {
        setCroppedAreaPixels(croppedPixels);
    }, []);

    const searchClick = e => {
        e.preventDefault();
        if (currentQuery.trim().length !== 0) {
            navigate(`/search?keyword=${currentQuery}`);
        } else {
            return;
        }
    };

	const closeCreateModal = () => {
		setShowCreateSubjectModal(false);
		setFeedName('');
		setFeedPhotoFile(null);
		setImageSrc(null);
		setCrop({ x: 0, y: 0 });
		setZoom(1);
		setCroppedAreaPixels(null);
		setSubjectDesc('');
		setTopicMode('auto');
		setManualTopics(['']);
		setSubjectAttachment(null);
		setCreateSubjectError('');
	};

	const createSubject = async () => {
		if (!feedName.trim()) { setCreateSubjectError('Subject needs a name'); return; }
		setCreateSubjectLoading(true);
		setCreateSubjectError('');
		try {
			const form = new FormData();
			form.append('feedName', feedName);
			form.append('type', feedType);
			form.append('isGroup', 'true');
			form.append('feedOwner', user?.user_id);
			form.append('viewerFeedId', viewer?.feed_id);
			form.append('description', subjectDesc);
			if (topicMode === 'auto') {
				form.append('autoGenerateTopics', 'true');
			} else {
				const validTopics = manualTopics.map(t => t.trim()).filter(Boolean);
				form.append('topics', JSON.stringify(validTopics));
			}
			if (subjectAttachment) form.append('attachment', subjectAttachment);
			if (imageSrc && croppedAreaPixels) {
				try {
					const blob = await GetCroppedImg(imageSrc, croppedAreaPixels);
					form.append('new_feed_photo', blob, 'cropped.jpg');
				} catch { setCreateSubjectError('Failed to crop image'); setCreateSubjectLoading(false); return; }
			} else if (feedPhotoFile) {
				form.append('new_feed_photo', feedPhotoFile);
			}
			const response = await api.post('/create_feed', form, { headers: { 'Content-Type': 'multipart/form-data' } });
			if (response.data?.success) {
				const created = response.data?.feed;
				const newFeed = { feed_id: created?.feed_id, feed_name: created?.feed_name, feed_photo: created?.feed_photo, link_type: 'g' };
				const followedFeeds = JSON.parse(localStorage.getItem('followedFeeds') || '[]');
				localStorage.setItem('followedFeeds', JSON.stringify([...followedFeeds, newFeed]));
				updateFeeds();
				closeCreateModal();
				navigate(`/g/${created?.feed_name}/graphs`);
			}
		} catch (error) {
			setCreateSubjectError(
				error.response?.status === 413
					? (error.response?.data?.message || 'File too large') + (!hasMembership ? '. Get membership for more' : '')
					: error.response?.data?.message || 'Error creating subject'
			);
		} finally {
			setCreateSubjectLoading(false);
		}
	};

    const toggleForm = () => {
        if (showForm) {
            setFeedName("");
            setFeedPhotoFile(null);
            setImageSrc(null);
            setCrop({ x: 0, y: 0 });
            setZoom(1);
            setCroppedAreaPixels(null);
        }
        setShowForm(!showForm);
        setAsideErrorMessage("");
    };

    const updateFeeds = useCallback(() => {
        try {
            const storedFeeds = JSON.parse(localStorage.getItem("followedFeeds")) || [];
            const storedDeepFeeds = JSON.parse(localStorage.getItem("deepFeeds")) || [];
            const storedUser = JSON.parse(localStorage.getItem("user")) || [];
            const deepFeedsWithContents = storedDeepFeeds.map(df => {
                const cachedContents = JSON.parse(
                    localStorage.getItem(`deepFeedContents_${df?.deep_feed_id}`)
                ) || [];
                return {
                    ...df,
                    feeds: cachedContents,
                };
            });
            setFeeds(storedFeeds.sort((a, b) =>
                a?.feed_name.localeCompare(b?.feed_name)
            ));
            setDeepFeeds(deepFeedsWithContents);
            setFeed(storedUser);
        } catch (error) {
            setAsideErrorMessage(error.response?.data?.message || "Error updating feeds");
            setFeeds([]);
            setDeepFeeds([]);
        }
    }, []);

    useEffect(() => {
        if (!isAuthenticated) {
            localStorage.clear();
        }
    }, [isAuthenticated]);

    return (
        <>
            {mobileOpen && (
                <div className="backdrop" onClick={closeDrawers} />
            )}
            <div className="container">
                <SwipeableAside className={leftClasses} position="left" isOpen={mobileOpen === "left"} onClose={closeDrawers} forwardedRef={feedContainerRef}>
                    {isAuthenticated ? (
                        <>
                            <div className="left-aside-feed-info">
                                <Link className="feed-link" to={`/u/${feed?.feed_name}`}>
                                    <img className="small-feed-photo" src={`${feed?.feed_photo}`} onError={(e) => e.currentTarget.src = '/media/site_images/blank-profile.png'} />
                                    <p className="feed-list-text">{feed?.feed_name}</p>
                                </Link>
                                <Link className="small-icon" to={`/settings/${feed?.feed_name}`} title="Settings">
                                    <FaCog />
                                </Link>
                            </div>
                            <div className="text-left w-90">
                                {/*<Link to="/help">
                                    <p className="small-text faded-text underline">Help</p>
                                </Link>*/}
                                <Link to="/feedback">
                                    <p className="small-text faded-text underline">Give feedback</p>
                                </Link>
                            </div>
                            <div className="sidebar-search-container">
                                <form className="sidebar-search-form" onSubmit={searchClick}>
                                    <MagnifyingGlassIcon className="sidebar-search-icon" />
                                    <input
                                        className="sidebar-search-input"
                                        type="text"
                                        placeholder="Search..."
                                        value={currentQuery}
                                        onChange={e => {
                                            if (e.target.value.length <= 1000) {
                                                setCurrentQuery(e.target.value);
                                                setHeaderErrorMessage("");
                                            }
                                        }}
                                    />
                                </form>
                            </div>
                            <DndContext sensors={sensors} collisionDetection={customCollisionDetection} onDragStart={dragStart} onDragEnd={dragEnd}>
                                <nav id="personal-feeds">
                                    <ul>
                                        <Link to="/notifications">
                                            <div className={`channel-link ${location.pathname.startsWith('/notifications') ? 'selected' : ''}`}>
                                                Notifications
                                                {state.total > 0 && <span className="unread-count">{state.total}</span>}
                                            </div>
                                        </Link>
                                        <Link to="/lessons" className={`channel-link ${location.pathname.startsWith('/lessons') ? 'selected' : ''}`}>
                                            Lessons
                                        </Link>
                                        <Link to="/explore" className={`channel-link ${location.pathname.startsWith('/explore') ? 'selected' : ''}`}>
                                            Explore
                                        </Link>
                                        <Link to="/saved/Main" className={`channel-link ${location.pathname.startsWith('/saved') ? 'selected' : ''}`}>
                                            Saved
                                        </Link>
                                    </ul>
                                </nav>
                                <div className="deep-feeds-container">
                                    {deepFeeds?.map(deepFeed => (
                                        <DeepFeedItem key={deepFeed?.deep_feed_id} deepFeed={deepFeed} onFeedAdded={registerFeedCallback} showHeader={true} />
                                    ))}
                                </div>
                                {feedLimitReached && (
                                <Link className="small-icon" to={`/settings/${user?.username}/membership`} type="button" style={{ marginLeft: '5px' }} title="View Membership">
                                        <Crown />
                                        <p className="icon-text">Get membership for more</p>
                                    </Link>
                                )}
                                <p className="tiny-text faded-text">{asideErrorMessage}</p>
                                <div id="create-feed-section">
                                    <button className="small-icon" onClick={() => setShowCreateSubjectModal(true)} style={{ alignSelf: 'flex-start', marginLeft: 'calc(5% + 10px)' }}>
                                        <FaPlusCircle />
                                        <p className="icon-text">Create Subject</p>
                                    </button>
                                </div>
                                <nav className="feed-list">
                                    <p className="tiny-text faded-text">Drag and drop to combine subjects</p>
                                    <ul className="feeds-list">
                                        {feeds?.map(feed => (
                                            <FeedItem key={feed?.feed_id} dragged={true} feed={feed} isChat={false} />
                                        ))}
                                    </ul>
                                </nav>
                            </DndContext>
                        </>
                    ) : (
                        <div style={{ alignItems: "center", display: "flex", flexDirection: "column", justifyContent: "space-between", height: "80%" }}>
                            <Link to="/welcome">
                                <p className="large-text faded-text" style={{ fontWeight: '700' }}>Thoughtfeed</p>
                            </Link>
                            <p className="small-text faded-text" style={{ fontWeight: '500', textAlign: 'center' }}>Personalised social learning</p>
                            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "10px" }}>
                                {isLinkedInInApp ? (
                                    <div className="tiny-text">
                                        Google sign-in is not supported inside LinkedIn. Please open this page in your browser to continue.
                                    </div>
                                ) : (
                                    <button type="button" onClick={handleGoogleLogin} className="google-oauth-button">
                                        <FcGoogle size={20} />
                                        <span>Login with Google</span>
                                    </button>
                                )}
                                <div className="divider-container">
                                    <div className="divider-line" />
                                    <span className="divider-text">or</span>
                                    <div className="divider-line" />
                                </div>
                                <Link to="/join" state={{ from: location.pathname }} className="large-icon">
                                    <FaArrowRight />
                                    <p className="icon-text">Join</p>
                                </Link>
                                <Link to="/login" state={{ from: location.pathname }} className="large-icon">
                                    <FaSignInAlt />
                                    <p className="icon-text">Login</p>
                                </Link>
                                <p className="faded-text" style={{ marginTop: "20px" }}>
                                    Join or login for more
                                </p>
                            </div>
                            <div />
                        </div>
                    )}
                </SwipeableAside>
                <main>
                    <header className={"base-header" + (desk.left ? " hide-left" : "") + (desk.right ? " hide-right" : "")}>
                        <button className="sidebar-toggle" onClick={toggleLeft} title={desk.left ? "Open sidebar" : "Close sidebar"}>
                            {(isMobile() && mobileOpen === "left") ||
                            (!isMobile() && !desk.left) ? (
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" strokeWidth="2">
                                	<>
                                        <line x1="21" y1="12" x2="7" y2="12" />
                                        <polyline points="11 8 7 12 11 16" />
                                        <line x1="3" y1="6" x2="3" y2="18" />
                                    </>
                                </svg>
                            ) : (
                                <>
                                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" strokeWidth="2">
                                        <>
                                            <line x1="3" y1="12" x2="17" y2="12" />
                                            <polyline points="13 8 17 12 13 16" />
                                            <line x1="21" y1="6" x2="21" y2="18" />
                                        </>
                                    </svg>
                                    {isMobile() && state.total > 0 && (
                                        <span className="sidebar-toggle-badge">{state.total}</span>
                                    )}
                                </>
                            )}
                        </button>
                        <form className="learn-form" onSubmit={handleLearnSubmit}>
                            <input
                                ref={learnFileRef}
                                type="file"
                                accept="application/pdf,image/png,image/jpeg,image/jpg,image/webp"
                                hidden
                                onChange={e => {
                                    const file = e.target.files[0];
                                    if (file) {
                                        const allowed = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
                                        if (!allowed.includes(file.type)) {
                                            setLearnError('Supported: PDF, PNG, JPG, WebP');
                                            e.target.value = '';
                                            return;
                                        }
                                        if (file.size > 10 * 1024 * 1024) {
                                            setLearnError('File must be under 10MB');
                                            e.target.value = '';
                                            return;
                                        }
                                        setLearnFile(file);
                                        setLearnError('');
                                    }
                                }}
                            />
                            <div className="learn-input-wrapper">
                                {isAuthenticated && <button
                                    type="button"
                                    className={`learn-attach-btn learn-desktop-only${learnFile ? ' has-file' : ''}`}
                                    onClick={() => hasMembership ? learnFileRef.current?.click() : showMembershipModal('Get membership to attach files as context when creating lessons.')}
                                    disabled={learnLoading}
                                    title={learnFile ? learnFile.name : 'Attach file (PDF or image)'}
                                >
                                    <FaPaperclip />
                                </button>}
                                <textarea
                                    ref={learnRef}
                                    className="learn-input"
                                    placeholder={isTranscribing ? "Transcribing..." : isRecording ? "Listening..." : isAuthenticated ? "What do you want to learn?" : "Log in to generate lessons"}
                                    value={learnPrompt}
                                    onChange={e => {
                                        if (isAuthenticated && e.target.value.length <= 500) {
                                            setLearnPrompt(e.target.value);
                                            setLearnError('');
                                        }
                                    }}
                                    onKeyDown={e => {
                                        if (e.key === 'Enter' && !e.shiftKey) {
                                            e.preventDefault();
                                            handleLearnSubmit(e);
                                        }
                                    }}
                                    rows={1}
                                    disabled={learnLoading || !isAuthenticated}
                                />
                                {isAuthenticated && <button
                                    type="button"
                                    className={`learn-voice-btn learn-desktop-only${isRecording ? ' recording' : ''}`}
                                    onClick={() => hasMembership ? toggleVoiceRecording() : showMembershipModal('Get membership to use voice input.')}
                                    disabled={learnLoading}
                                    title={isRecording ? 'Stop recording' : 'Voice input'}
                                >
                                    {isRecording ? <FaStop /> : <FaMicrophone />}
                                </button>}
                                <button type="submit" className="learn-submit-btn" disabled={learnLoading || !learnPrompt.trim() || !isAuthenticated} title="Create lesson">
                                    {learnLoading ? (
                                        <>
                                            <div className="learn-spinner" />
                                            <span className="learn-loading-text">Building lesson</span>
                                        </>
                                    ) : (
                                        <FaArrowRight />
                                    )}
                                </button>
                            </div>
                            <div className="learn-toolbar">
                                {isAuthenticated && <button
                                    type="button"
                                    className={`learn-attach-btn learn-mobile-only${learnFile ? ' has-file' : ''}`}
                                    onClick={() => hasMembership ? learnFileRef.current?.click() : showMembershipModal('Get membership to attach files as context when creating lessons.')}
                                    disabled={learnLoading}
                                    title={learnFile ? learnFile.name : 'Attach file (PDF or image)'}
                                >
                                    <FaPaperclip />
                                </button>}
                                {isAuthenticated && <button
                                    type="button"
                                    className={`learn-voice-btn learn-mobile-only${isRecording ? ' recording' : ''}`}
                                    onClick={() => hasMembership ? toggleVoiceRecording() : showMembershipModal('Get membership to use voice input.')}
                                    disabled={learnLoading}
                                    title={isRecording ? 'Stop recording' : 'Voice input'}
                                >
                                    {isRecording ? <FaStop /> : <FaMicrophone />}
                                </button>}
                                {isAuthenticated && <div className="learn-settings-wrapper" ref={settingsRef}>
                                    <button type="button" className="learn-settings-btn" onClick={() => { setShowSettings(!showSettings); if (showSettings) setShowContentTypes(false); }} title="Lesson settings">
                                        <FaCog />
                                    </button>
                                    {showSettings && (
                                        <div className="learn-settings-dropdown">
                                                <div className="learn-setting-row">
                                                    <label>Difficulty</label>
                                                    <select value={lessonSettings.difficulty} onChange={e => updateLessonSetting('difficulty', e.target.value)}>
                                                        <option value="Beginner">Beginner</option>
                                                        <option value="Intermediate">Intermediate</option>
                                                        <option value="Advanced">Advanced</option>
                                                    </select>
                                                </div>
                                                <div className="learn-setting-row">
                                                    <label>Part length</label>
                                                    <select value={lessonSettings.lessonLength} onChange={e => updateLessonSetting('lessonLength', e.target.value)}>
                                                        <option value="Short">Short</option>
                                                        <option value="Medium">Medium</option>
                                                        <option value="Long">Long</option>
                                                    </select>
                                                </div>
                                                <div className="learn-setting-row">
                                                    <label>Section detail</label>
                                                    <select value={lessonSettings.sectionLength} onChange={e => updateLessonSetting('sectionLength', e.target.value)}>
                                                        <option value="Short">Low</option>
                                                        <option value="Medium">Medium</option>
                                                        <option value="Long">High</option>
                                                    </select>
                                                </div>
                                                <div className="learn-setting-row">
                                                    <label>Lesson parts</label>
                                                    <select value={lessonSettings.courseLength} onChange={e => updateLessonSetting('courseLength', e.target.value)}>
                                                        <option value="Short">3</option>
                                                        <option value="Medium">5</option>
                                                        <option value="Long">8</option>
                                                    </select>
                                                </div>
                                                <div className="learn-setting-row">
                                                    <label>Tone</label>
                                                    <select value={lessonSettings.tone ?? 'Formal'} onChange={e => updateLessonSetting('tone', e.target.value)}>
                                                        <option value="Casual">Casual</option>
                                                        <option value="Formal">Formal</option>
                                                    </select>
                                                </div>
                                                <button type="button" className={`learn-content-types-toggle ${showContentTypes ? 'open' : ''}`} onClick={() => setShowContentTypes(!showContentTypes)}>
                                                    <label>Content types</label>
                                                    <svg width="12" height="12" viewBox="0 0 12 12" className="learn-chevron"><polyline points="3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
                                                </button>
                                                {showContentTypes && (
                                                <div className="learn-content-types">
                                                <div className="learn-setting-row">
                                                    <label>Quiz questions</label>
                                                    <button
                                                        type="button"
                                                        className={`learn-toggle ${lessonSettings.includeQuiz ? 'active' : ''}`}
                                                        onClick={() => updateLessonSetting('includeQuiz', !lessonSettings.includeQuiz)}
                                                    >
                                                        {lessonSettings.includeQuiz ? 'On' : 'Off'}
                                                    </button>
                                                </div>
                                                <div className="learn-setting-row">
                                                    <label>Written answers</label>
                                                    <button
                                                        type="button"
                                                        className={`learn-toggle ${lessonSettings.includeWritten ? 'active' : ''}`}
                                                        onClick={() => updateLessonSetting('includeWritten', !lessonSettings.includeWritten)}
                                                    >
                                                        {lessonSettings.includeWritten ? 'On' : 'Off'}
                                                    </button>
                                                </div>
                                                <div className="learn-setting-row">
                                                    <label>Images</label>
                                                    <button
                                                        type="button"
                                                        className={`learn-toggle ${(lessonSettings.includeImages ?? true) ? 'active' : ''}`}
                                                        onClick={() => updateLessonSetting('includeImages', !(lessonSettings.includeImages ?? true))}
                                                    >
                                                        {(lessonSettings.includeImages ?? true) ? 'On' : 'Off'}
                                                    </button>
                                                </div>
                                                <div className="learn-setting-row">
                                                    <label>Charts &amp; diagrams</label>
                                                    <button
                                                        type="button"
                                                        className={`learn-toggle ${hasMembership && (lessonSettings.includeCharts ?? true) ? 'active' : ''}`}
                                                        onClick={() => hasMembership ? updateLessonSetting('includeCharts', !(lessonSettings.includeCharts ?? true)) : showMembershipModal('Get membership to include charts and diagrams in your lessons.')}
                                                    >
                                                        {hasMembership && (lessonSettings.includeCharts ?? true) ? 'On' : 'Off'}
                                                    </button>
                                                </div>
                                                <div className="learn-setting-row">
                                                    <label>YouTube videos</label>
                                                    <button
                                                        type="button"
                                                        className={`learn-toggle ${(lessonSettings.includeVideo ?? true) ? 'active' : ''}`}
                                                        onClick={() => updateLessonSetting('includeVideo', !(lessonSettings.includeVideo ?? true))}
                                                    >
                                                        {(lessonSettings.includeVideo ?? true) ? 'On' : 'Off'}
                                                    </button>
                                                </div>
                                                {/* Interactive apps toggle — temporarily disabled
                                                <div className="learn-setting-row">
                                                    <label>Interactive apps</label>
                                                    <button
                                                        type="button"
                                                        className={`learn-toggle ${hasMembership && (lessonSettings.includeInteractive ?? true) ? 'active' : ''}`}
                                                        onClick={() => hasMembership ? updateLessonSetting('includeInteractive', !(lessonSettings.includeInteractive ?? true)) : showMembershipModal('Get membership to include interactive apps in your lessons.')}
                                                    >
                                                        {hasMembership && (lessonSettings.includeInteractive ?? true) ? 'On' : 'Off'}
                                                    </button>
                                                </div>
                                                */}
                                                </div>
                                                )}
                                            </div>
                                        )}
                                </div>}
                            </div>
                            {learnFile && (
                                <div className="learn-file-chip">
                                    <span className="learn-file-name">{learnFile.name}</span>
                                    <button type="button" className="learn-file-remove" onClick={() => { setLearnFile(null); if (learnFileRef.current) learnFileRef.current.value = ''; }}>
                                        <FaTimes />
                                    </button>
                                </div>
                            )}
                            {learnError && <p className="learn-error">{learnError}</p>}
                        </form>
                        {headerErrorMessage && (
                            <p className="error-message">{headerErrorMessage}</p>
                        )}
                        <button className="sidebar-toggle" onClick={toggleRight} title={desk.right ? "Open sidebar" : "Close sidebar"}>
                            {(isMobile() && mobileOpen === "right") ||
                            (!isMobile() && !desk.right) ? (
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" strokeWidth="2">
                                    <>
                                        <line x1="3" y1="12" x2="17" y2="12" />
                                        <polyline points="13 8 17 12 13 16" />
                                        <line x1="21" y1="6" x2="21" y2="18" />
                                    </>
                                </svg>
                            ) : (
                                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" strokeWidth="2">
                                	<>
                                        <line x1="21" y1="12" x2="7" y2="12" />
                                        <polyline points="11 8 7 12 11 16" />
                                        <line x1="3" y1="6" x2="3" y2="18" />
                                    </>
                                </svg>
                            )}
                        </button>
                    </header>
                    <div className={contentClasses}>
                        <Outlet context={{ rightClasses, updateFeeds, closeDrawers, mobileOpen }} />
                    </div>
                </main>
            </div>
            <InputModal isOpen={nameModalOpen} onConfirm={nameModalConfirm} onCancel={nameModalCancel} title={pendingDeepFeed ?
                    `Combine ${pendingDeepFeed.sourceFeed?.feed_name || pendingDeepFeed.sourceFollow?.display_name || pendingDeepFeed.sourceFollow?.handle} and ${pendingDeepFeed.targetFeed?.feed_name || pendingDeepFeed.targetFollow?.display_name || pendingDeepFeed.targetFollow?.handle}` :
                    'Name your combined feed'
                }
                placeholder="Enter combined feed name..."
            />
            {!isAuthenticated && mobileOpen !== "left" && (
                <footer className="mobile-auth-footer">
                    {isLinkedInInApp ? (
                        <div className="tiny-text" style={{ maxWidth: '50vw' }}>
                            Google sign-in is not supported inside LinkedIn. Please open this page in your browser to continue.
                        </div>
                    ) : (
                        <button type="button" onClick={handleGoogleLogin} className="google-oauth-button">
                            <FcGoogle size={20} />
                            <span>Google login</span>
                        </button>
                    )}
                    <Link to="/join" className="large-icon">
                        <FaArrowRight />
                        <p className="icon-text">Join</p>
                    </Link>
                    <button className="large-icon" onClick={() => navigate("/login", { state: { from: location.pathname } })} style={{ background: "none", border: "none", cursor: "pointer" }}>
                        <FaSignInAlt />
                        <p className="icon-text">Login</p>
                    </button>
                </footer>
            )}
            <CreateSubjectModal
                isOpen={showCreateSubjectModal}
                onClose={closeCreateModal}
                onSubmit={createSubject}
                feedName={feedName} setFeedName={setFeedName}
                subjectDesc={subjectDesc} setSubjectDesc={setSubjectDesc}
                feedPhotoFile={feedPhotoFile} imageSrc={imageSrc}
                crop={crop} setCrop={setCrop} zoom={zoom} setZoom={setZoom}
                onCropComplete={onCropComplete} handleFileChange={handleFileChange}
                subjectAttachment={subjectAttachment} setSubjectAttachment={setSubjectAttachment}
                hasMembership={hasMembership}
                onMembershipRequired={() => { setShowCreateSubjectModal(false); showMembershipModal('Get membership to attach materials for context when creating a subject.'); }}
                feedType={feedType} setFeedType={setFeedType}
                topicMode={topicMode} setTopicMode={setTopicMode}
                manualTopics={manualTopics} setManualTopics={setManualTopics}
                loading={createSubjectLoading}
                error={createSubjectError}
            />
            <MembershipModal
                isOpen={showAttachMembershipModal}
                onClose={() => setShowAttachMembershipModal(false)}
                message={membershipModalMessage}
            />
        </>
    );
};

export default BaseLayout;
