//Properties that the frontend does not need to receive
export const excludedAttrs = [
	'rank_hotness',
	'rank_updated_at',
    'language',
	'boost_amount'
];

export function stripExcludedAttributes(posts) {
	return posts.map(p => {
		const obj = p.dataValues ? { ...p.dataValues } : { ...p };
		excludedAttrs.forEach(attr => delete obj[attr]);
		return obj;
	});
}