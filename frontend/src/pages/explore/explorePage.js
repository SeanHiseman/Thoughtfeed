import api from '../../api';
import { AuthContext } from "../../components/authContext";
import { ChunkFeeds } from "../../functions/chunkFeeds";
import ContentWidget from "../../components/content/contentWidget";
import FeedWidget from "../../components/content/feedWidget";
import SwipeableAside from "../../components/swipeableAside";
import { useMemo, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";

const FEEDS_PER_PAGE = 60;
const LESSONS_PER_PAGE = 20;

const ExplorePage = () => {
	const [errorMessage, setErrorMessage] = useState("");
	const [feedPage, setFeedPage] = useState(0);
	const [feeds, setFeeds] = useState([]);
	const [hasMoreFeeds, setHasMoreFeeds] = useState(true);
	const [hasMoreLessons, setHasMoreLessons] = useState(true);
	const [isLoading, setIsLoading] = useState(false);
	const [lessonPage, setLessonPage] = useState(0);
	const [lessons, setLessons] = useState([]);
	const { isAuthenticated, viewer } = useContext(AuthContext);
	const { rightClasses, updateFeeds, closeDrawers, mobileOpen } = useOutletContext();
	const scrollRef = useRef(null);

	const isMobile = () => window.matchMedia("(max-width:768px)").matches;

    const computedRightClasses = [
        rightClasses,
        isMobile() && mobileOpen === "right" ? "open" : ""
    ].filter(Boolean).join(" ");

	const fetchFeeds = useCallback(async (page = 0) => {
		try {
			const cached = localStorage.getItem("followedFeeds");
			const excludedFeedIds = cached ? JSON.parse(cached).map(f => f.feed_id) : [];
			const response = await api.post("/explore_feeds", {
				limit: FEEDS_PER_PAGE,
				offset: page * FEEDS_PER_PAGE,
				exclude: [...excludedFeedIds],
				subjectsOnly: true
			});
			const newFeeds = response.data?.feeds || [];
			if (newFeeds.length === 0) {
				setHasMoreFeeds(false);
				return;
			}
			setHasMoreFeeds(response.data?.hasMore ?? false);
			if (page === 0) {
				setFeeds(newFeeds);
			} else {
				setFeeds(prev => [...prev, ...newFeeds]);
			}
		} catch (error) {
			setErrorMessage(error.response?.data?.message || "Failed to fetch subjects");
			setHasMoreFeeds(false);
		}
	}, []);

	const fetchLessons = useCallback(async (page = 0) => {
		try {
			const cached = localStorage.getItem("followedFeeds");
			const excludeFeedIds = cached ? JSON.parse(cached).map(f => f.feed_id) : [];
			const response = await api.post("/explore_posts", {
				limit: LESSONS_PER_PAGE,
				offset: page * LESSONS_PER_PAGE,
				lessonsOnly: true,
				excludeFeedIds
			});
			const newLessons = Array.isArray(response.data?.posts) ? response.data.posts : [];
			setHasMoreLessons(response.data?.hasMore ?? false);
			if (page === 0) {
				setLessons(newLessons);
			} else {
				setLessons(prev => [...prev, ...newLessons]);
			}
		} catch (error) {
			setErrorMessage(error.response?.data?.message || "Failed to fetch lessons");
			setHasMoreLessons(false);
		}
	}, []);

	const loadMore = useCallback(async () => {
		if (isLoading || (!hasMoreFeeds && !hasMoreLessons)) return;
		setIsLoading(true);
		const nextFeedPage = feedPage + 1;
		const nextLessonPage = lessonPage + 1;
		if (hasMoreFeeds) {
			await fetchFeeds(nextFeedPage);
			setFeedPage(nextFeedPage);
		}
		if (hasMoreLessons) {
			await fetchLessons(nextLessonPage);
			setLessonPage(nextLessonPage);
		}
		setIsLoading(false);
	}, [isLoading, fetchFeeds, fetchLessons, feedPage, lessonPage, hasMoreFeeds, hasMoreLessons]);

	const handleScroll = useCallback(() => {
		const element = scrollRef.current;
		if (!element || isLoading) return;
		const threshold = window.innerHeight * 2;
		const distanceFromBottom = element.scrollHeight - element.scrollTop - element.clientHeight;
		if (distanceFromBottom <= threshold) {
			loadMore();
		}
	}, [loadMore, isLoading]);

	// Pattern: 3 subjects, 1 lesson, 3 subjects, 1 lesson...
	const combinedItems = useMemo(() => {
		const feedTriplets = ChunkFeeds(feeds, 3).map(f => ({ type: "feedTriplet", data: f }));
		const lessonItems = lessons.map(p => ({ type: "lesson", data: p }));
		const interspersed = [];
		let feedIndex = 0;
		let lessonIndex = 0;
		while (feedIndex < feedTriplets.length || lessonIndex < lessonItems.length) {
			if (feedIndex < feedTriplets.length) {
				interspersed.push(feedTriplets[feedIndex]);
				feedIndex++;
			}
			if (lessonIndex < lessonItems.length) {
				interspersed.push(lessonItems[lessonIndex]);
				lessonIndex++;
			}
		}
		return interspersed;
	}, [feeds, lessons]);

	// Initial fetch
	useEffect(() => {
		setIsLoading(true);
		Promise.all([fetchFeeds(0), fetchLessons(0)]).then(() => setIsLoading(false));
	}, [fetchFeeds, fetchLessons]);

	const isInitialLoad = isLoading && feeds.length === 0 && lessons.length === 0;

	document.title = "Explore";
	return (
		<div className="standard-container">
			<div ref={scrollRef} onScroll={handleScroll} className="channel-feed">
				{isInitialLoad ? (
					<div className="flex justify-center items-center h-64">
						<span className="large-text faded-text">Loading...</span>
					</div>
				) : (
					<div className="flex flex-col w-99">
						{combinedItems.map((item, idx) => item?.type === "lesson" ? (
							<div key={`lesson-${item?.data?.post_id}`}>
								<ContentWidget post={item.data} collapsed />
							</div>
						) : (
							<div key={`feedtriplet-${idx}`} className="grid grid-cols-3 gap-3 w-full med-mar-bottom med-mar-top">
								{item.data.map(feed => (
									<FeedWidget key={feed?.feed_id} feed={feed} isAuthenticated={isAuthenticated} updateFeeds={updateFeeds} viewerId={viewer?.feed_id} />
								))}
							</div>
						))}
						{isLoading && (feeds.length > 0 || lessons.length > 0) && (
							<div className="flex justify-center items-center" style={{ padding: '20px 0' }}>
								<span className="large-text faded-text">Loading more...</span>
							</div>
						)}
					</div>
				)}
			</div>
			<SwipeableAside className={computedRightClasses} position="right" isOpen={mobileOpen === "right"} onClose={closeDrawers}>
				<p className="large-text bold">Explore</p>
				<p className="small-text faded-text">{errorMessage}</p>
			</SwipeableAside>
		</div>
	);
};

export default ExplorePage;
