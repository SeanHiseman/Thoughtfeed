Info:

This codebase was previously used for a social media site. Be aware of the following conversions:

'group feeds' are now subjects. is_group determines if a feed is for a user or a subject. Users have their own feeds.

'channels' are now topics

'posts' contain lessons. Note that users will stil be able to make posts that don't contains lessons, so lessons are stored seperately and included in the contentWidget. 

each lesson is split into parts. Note that sometimes, lessons comprised of posts may overall be referred to as a 'course'


Instructions:

When implementing new code, always add necessary tests to the testing suite

Minimise API calls. For info personal to the user, cache in local storage rather than relying on API calls where possible. 

Minimise code duplication. Use reusable helpers and functions where possible.

No need to run react builds.

Use alphabetial order for code where possible.

Use the app.js component for all frontend api calls.


Styling:

Do not use timed transitions, they should be instant. Do not use colour gradients, especially purple.

When styling css, try to use variables in variables.css. Add your own if needed.

Do not describe things in the frontend as 'generating', but rather as 'creating'. Do not describe anything as being 'AI'.

Don't use borders