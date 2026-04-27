const FeedPhoto = ({ className, photo, style, ...props }) => {
    if (photo?.startsWith('#')) {
        const { alt, draggable, loading, onError, ...rest } = props;
        return <div className={className} style={{ ...style, backgroundColor: photo }} {...rest} />;
    }
    return (
        <img
            className={className}
            src={photo}
            style={style}
            onError={(e) => { e.currentTarget.src = '/media/site_images/blank-profile.png'; }}
            {...props}
        />
    );
};

export default FeedPhoto;
