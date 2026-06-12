import { useEffect, useState } from 'react';

// Feeds are chunked into rows before posts are interleaved. Use pairs on
// mobile and triplets on wider screens so the rows match the grid columns.
export default function useFeedsPerRow() {
	const query = '(max-width:768px)';
	const [feedsPerRow, setFeedsPerRow] = useState(() => window.matchMedia(query).matches ? 2 : 3);

	useEffect(() => {
		const mq = window.matchMedia(query);
		const update = () => setFeedsPerRow(mq.matches ? 2 : 3);
		mq.addEventListener('change', update);
		return () => mq.removeEventListener('change', update);
	}, []);

	return feedsPerRow;
}
