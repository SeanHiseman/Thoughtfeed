this codebase was previously used for a social media site. Be aware of the following conversions:

'group feeds' are now subjects. is_group determines if a feed is for a user or a subject. Users have their own feeds.

'channels' are now topics

'posts' contain lessons. Note that users will stil be able to make posts that don't contains lessons, so lessons are stored seperately and included in the contentWidget. 