const FALLBACK_PHOTO = '/media/site_images/blank-profile.png';

const FeedPhoto = ({ className, photo, style, ...props }) => {
    if (photo?.startsWith('#')) {
        const { alt, draggable, loading, onError, ...rest } = props;
        return <div className={className} style={{ ...style, backgroundColor: photo }} {...rest} />;
    }
    return (
        <img
            className={className}
            src={photo || FALLBACK_PHOTO}
            style={style}
            onError={(e) => { e.currentTarget.src = FALLBACK_PHOTO; }}
            {...props}
        />
    );
};

export default FeedPhoto;
