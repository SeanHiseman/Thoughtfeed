import api from '../../api';
import { AuthContext } from "../../components/authContext";
import { ChunkFeeds } from "../../functions/chunkFeeds";
import CombinedFeedWidget from "../../components/content/combinedFeedWidget";
import ContentWidget from "../../components/content/contentWidget";
import FeedWidget from "../../components/content/feedWidget";
import SwipeableAside from "../../components/swipeableAside";
import { useMemo, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";

const FEEDS_PER_PAGE = 60;
const LESSONS_PER_PAGE = 20;

const ExplorePage = () => {
	const [combinedFeeds, setCombinedFeeds] = useState([]);
	const [errorMessage, setErrorMessage] = useState("");
	const [feedPage, setFeedPage] = useState(0);
	const [feeds, setFeeds] = useState([]);
	const [filterView, setFilterView] = useState("all");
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
			});
			const newFeeds = response.data?.feeds || [];
			if (page === 0) {
				setCombinedFeeds(response.data?.combinedFeeds || []);
			}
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
			setErrorMessage(error.response?.data?.message || "Failed to fetch results");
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
		if (hasMoreFeeds) {
			const next = feedPage + 1;
			await fetchFeeds(next);
			setFeedPage(next);
		}
		if (hasMoreLessons) {
			const next = lessonPage + 1;
			await fetchLessons(next);
			setLessonPage(next);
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

	const combinedItems = useMemo(() => {
		if (filterView !== "all") return [];
		// Interleave combined feeds into the regular feed list before chunking
		const allFeeds = [...combinedFeeds, ...feeds];
		const feedTriplets = ChunkFeeds(allFeeds, 3).map(f => ({ type: "feedTriplet", data: f }));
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
	}, [combinedFeeds, feeds, lessons, filterView]);

	useEffect(() => {
		setIsLoading(true);
		Promise.all([fetchFeeds(0), fetchLessons(0)]).then(() => setIsLoading(false));
	}, [fetchFeeds, fetchLessons]);

	const isInitialLoad = isLoading && feeds.length === 0 && lessons.length === 0;

	const FILTER_OPTIONS = [
		{ key: "all", label: "All" },
		{ key: "lessons", label: "Lessons" },
		{ key: "subjects", label: "Subjects" },
		{ key: "users", label: "Users" },
	];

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
						{filterView === "all" && combinedItems.map((item, idx) => item?.type === "lesson" ? (
							<div key={`lesson-${item?.data?.post_id}`} className="large-mar-bottom">
								<ContentWidget post={item.data} collapsed />
							</div>
						) : (
							<div key={`feedtriplet-${idx}`} className="grid grid-cols-3 gap-3 w-full large-mar-bottom">
								{item.data.map(feed => feed?.is_combined_feed ? (
									<CombinedFeedWidget key={feed.feed_id} feed={feed} onFollowChange={updateFeeds} />
								) : (
									<FeedWidget key={feed?.feed_id} feed={feed} isAuthenticated={isAuthenticated} updateFeeds={updateFeeds} viewerId={viewer?.feed_id} />
								))}
							</div>
						))}
						{filterView === "lessons" && (
							lessons.length === 0 && !isLoading
								? <span className="large-text faded-text">No matches for this filter</span>
								: lessons.map(lesson => (
									<div key={`lesson-${lesson?.post_id}`} className="large-mar-bottom">
										<ContentWidget post={lesson} collapsed />
									</div>
								))
						)}
						{filterView === "subjects" && (() => {
							const subjectFeeds = [...combinedFeeds, ...feeds.filter(f => f.is_group)];
							return subjectFeeds.length === 0 && !isLoading
								? <span className="large-text faded-text">No matches for this filter</span>
								: (
									<div className="grid grid-cols-3 gap-3 w-full large-mar-bottom">
										{subjectFeeds.map(feed => feed?.is_combined_feed ? (
											<CombinedFeedWidget key={feed.feed_id} feed={feed} onFollowChange={updateFeeds} />
										) : (
											<FeedWidget key={feed?.feed_id} feed={feed} isAuthenticated={isAuthenticated} updateFeeds={updateFeeds} viewerId={viewer?.feed_id} />
										))}
									</div>
								);
						})()}
						{filterView === "users" && (() => {
							const userFeeds = feeds.filter(f => !f.is_group);
							return userFeeds.length === 0 && !isLoading
								? <span className="large-text faded-text">No matches for this filter</span>
								: (
									<div className="grid grid-cols-3 gap-3 w-full large-mar-bottom">
										{userFeeds.map(feed => (
											<FeedWidget key={feed?.feed_id} feed={feed} isAuthenticated={isAuthenticated} updateFeeds={updateFeeds} viewerId={viewer?.feed_id} />
										))}
									</div>
								);
						})()}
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
				<nav className="channel-list large-mar-top">
					<ul>
						{FILTER_OPTIONS.map(opt => (
							<li key={opt.key} className={`channel-link ${filterView === opt.key ? 'selected' : ''}`} onClick={() => setFilterView(opt.key)}>
								{opt.label}
							</li>
						))}
					</ul>
				</nav>
				<p className="small-text faded-text">{errorMessage}</p>
			</SwipeableAside>
		</div>
	);
};

export default ExplorePage;
